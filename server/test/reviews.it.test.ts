import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { Review, StructuredRequest, StructuredResult } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/**
 * A unified diff touching src/config.ts (line 11 added) so grounding can keep a
 * finding on line 11 and drop one on line 999 / a non-existent file.
 */
const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** A Review fixture: one valid finding (line 11), one hallucinated (line 999). */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
    {
      id: 'f-halluc',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding on a line not in the diff',
      file: 'src/config.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'This line does not exist in the diff.',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `payments-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Add rate limiting. Closes #471.',
    })
    .returning();
  // persist the patch so the reviewer can reconstruct a diff (MockGit also returns one)
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return { repo: repo!, pr: pr! };
}

d('A2 reviews + agents (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(structured: unknown, provider: 'openai' | 'anthropic' = 'openai') {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: {
          [provider]: new MockLLMProvider(provider, { structured }),
        },
      },
    });
  }

  it('agents CRUD', async () => {
    const app = await appWith(REVIEW_FIXTURE);

    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: 'Test Reviewer',
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'You are a reviewer.',
      },
    });
    expect(created.statusCode).toBe(201);
    const agent = created.json();
    expect(agent.version).toBe(1);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(list.some((a: { id: string }) => a.id === agent.id)).toBe(true);

    // a config change bumps version
    const updated = (
      await app.inject({
        method: 'PUT',
        url: `/agents/${agent.id}`,
        payload: { system_prompt: 'Updated prompt.' },
      })
    ).json();
    expect(updated.version).toBe(2);

    await app.close();
  });

  it('runs a review: map-reduce + grounding drops the hallucinated finding, keeps the valid one', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Sec', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.runs).toHaveLength(1);

    // runReview is fire-and-forget: wait for the background run, then read the
    // persisted reviews (the POST returns runIds, not the reviews themselves).
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews).toHaveLength(1);

    const review = reviews[0];
    expect(review.verdict).toBe('request_changes');
    // Score is derived from the GROUNDED findings, not the model's self-reported
    // 42: grounding keeps one CRITICAL (line 11) ⇒ 100 − 35 = 65.
    expect(review.score).toBe(65);
    // grounding kept only the valid finding (line 11), dropped the line-999 one
    expect(review.findings).toHaveLength(1);
    expect(review.findings[0].file).toBe('src/config.ts');
    expect(review.findings[0].start_line).toBe(11);

    // a run_traces document was written (single doc)
    const runId = body.runs[0].run_id;
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.config.model).toBe('gpt-4.1');
    expect(trace.stats.grounding).toBe('1/2 passed');
    expect(trace.log.length).toBeGreaterThan(0);
    // MockLLMProvider prices every call at $0.001, so a single-pass review costs
    // exactly that — the COST tile in the run trace reads this field.
    expect(trace.stats.cost_usd).toBeCloseTo(0.001, 6);

    // agent_runs row populated for A5 to aggregate
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    expect(run!.status).toBe('done');
    expect(run!.findingsCount).toBe(1);
    expect(run!.grounding).toBe('1/2 passed');
    // cost survives the round-trip to Postgres (agent_runs.cost_usd)
    expect(run!.costUsd).toBeCloseTo(0.001, 6);

    // the review DTO joins the run's economics, feeding the verdict banner,
    // the review-run accordion header and the PR list's cost column
    expect(review.cost_usd).toBeCloseTo(0.001, 6);
    expect(review.tokens_in).toBe(100);
    expect(review.tokens_out).toBe(50);

    // the PR list surfaces the latest review's cost
    const list = (await app.inject({ method: 'GET', url: `/repos/${pr.repoId}/pulls` })).json();
    const listed = list.find((p: { id: string }) => p.id === pr.id);
    expect(listed.cost_usd).toBeCloseTo(0.001, 6);

    await app.close();
  });

  it('dual-provider structured output: anthropic provider returns the same Review shape', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'anthropic');
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Claude Rev', provider: 'anthropic', model: 'claude-x', system_prompt: 'rev' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews[0].findings).toHaveLength(1);
    expect(reviews[0].model).toBe('claude-x');
    await app.close();
  });

  it('finding actions: accept, dismiss', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'ActAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    const findingId = reviews[0].findings[0].id;

    const accepted = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/accept` })
    ).json();
    expect(accepted.finding.accepted_at).not.toBeNull();

    const dismissed = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` })
    ).json();
    expect(dismissed.finding.dismissed_at).not.toBeNull();
    expect(dismissed.finding.accepted_at).toBeNull();

    await app.close();
  });

  it('SSE: /runs/:id/events streams events and completes', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'SseAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    // The run is synchronous; events are buffered on the bus. Subscribing after
    // the run still replays the buffer (replay-first semantics), then completes.
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = body.runs[0].run_id;

    const sse = await app.inject({ method: 'GET', url: `/runs/${runId}/events` });
    expect(sse.statusCode).toBe(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    // The replay buffer should contain our log lines as SSE `data:` frames.
    expect(sse.payload).toContain('Starting review');
    expect(sse.payload).toContain('Citation grounding');
    await app.close();
  });

  it('run all enabled agents reviews with each enabled agent', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    // seed has 2 enabled agents; we may have created more above in this PR's ws.
    expect(body.runs.length).toBeGreaterThanOrEqual(2);
    await app.close();
  });

  describe('intent layer in the review run', () => {
    const INTENT = {
      intent: 'Add rate limiting to public endpoints',
      in_scope: ['limiter middleware'],
      out_of_scope: ['auth rewrite'],
      confidence: 0.9,
    };
    const intentCalls = (llm: MockLLMProvider) =>
      llm.calls.filter(
        (c) => c.method === 'completeStructured' && (c.req as { schemaName: string }).schemaName === 'IntentDerivation',
      );

    class IntentFailingLLM extends MockLLMProvider {
      override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
        if (req.schemaName === 'IntentDerivation') {
          this.calls.push({ method: 'completeStructured', req });
          throw Object.assign(new Error('intent upstream exploded'), { status: 500 });
        }
        return super.completeStructured(req);
      }
    }

    function intentApp(intentLlm: MockLLMProvider, reviewLlm: MockLLMProvider) {
      return buildApp({
        config: config(),
        db: pg.handle.db,
        overrides: {
          embedder: new MockEmbedder(),
          git: new MockGitClient({ diff: DIFF }),
          // no GitHub token → linked issues stay `unresolved`, no real network
          secrets: { get: async () => undefined },
          llm: { openrouter: intentLlm, openai: reviewLlm, anthropic: reviewLlm },
        },
      });
    }

    it('derives intent ONCE for N agents, caches it, and puts it in every prompt + Live Log', async () => {
      const intentLlm = new MockLLMProvider('openai', { structuredBySchema: { IntentDerivation: INTENT } });
      const reviewLlm = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
      const app = await intentApp(intentLlm, reviewLlm);
      const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

      const body = (
        await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
      ).json();
      expect(body.runs.length).toBeGreaterThanOrEqual(2);
      await waitForPrRuns(pg.handle.db, pr.id, { expected: body.runs.length });

      expect(intentCalls(intentLlm)).toHaveLength(1); // not once per agent

      let withIntent = 0;
      for (const r of body.runs as { run_id: string }[]) {
        const trace = (await app.inject({ method: 'GET', url: `/runs/${r.run_id}/trace` })).json();
        const msgs = trace.log.map((l: { msg: string }) => l.msg).join('\n');
        expect(msgs).toMatch(/Deriving PR intent \(openrouter\/deepseek\/deepseek-v4-flash\)/);
        expect(msgs).toMatch(/intent source title: used/);
        expect(msgs).toMatch(/Intent derived — confidence 0\.45 \(inferred\)/);
        // tokens, cost and latency are on the same line (metadata only)
        expect(msgs).toMatch(/Intent derived — .*· 100\/50 tokens · \$0\.0010 · \d+\.\ds/);
        // Live Log carries metadata only, never source text
        expect(msgs).not.toContain('Add rate limiting. Closes');
        if (trace.prompt_assembly.user.includes('## PR intent (derived; confidence: medium 45%')) {
          withIntent++;
          expect(trace.prompt_assembly.user).toContain('<untrusted source="pr-intent">');
          expect(trace.prompt_assembly.user).toContain('Add rate limiting to public endpoints');
        }
      }
      expect(withIntent).toBeGreaterThan(0);

      // a second review of the same PR/head hits the cache → still 1 call
      const again = (
        await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
      ).json();
      await waitForPrRuns(pg.handle.db, pr.id, { expected: body.runs.length + again.runs.length });
      expect(intentCalls(intentLlm)).toHaveLength(1);
      const trace2 = (await app.inject({ method: 'GET', url: `/runs/${again.runs[0].run_id}/trace` })).json();
      expect(trace2.log.map((l: { msg: string }) => l.msg).join('\n')).toMatch(/Intent cached \(head a1b2c3d/);
      await app.close();
    });

    it('an intent failure never fails the review (heuristic intent, exactly one intent call)', async () => {
      const intentLlm = new IntentFailingLLM('openai');
      const reviewLlm = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
      const app = await intentApp(intentLlm, reviewLlm);
      const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
      const agent = (
        await app.inject({
          method: 'POST',
          url: '/agents',
          payload: { name: 'IntentFail', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
        })
      ).json();
      const body = (
        await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
      ).json();
      const runs = await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
      expect(runs[0]!.status).toBe('done');
      expect(intentCalls(intentLlm)).toHaveLength(1);
      const trace = (await app.inject({ method: 'GET', url: `/runs/${body.runs[0].run_id}/trace` })).json();
      const msgs = trace.log.map((l: { msg: string }) => l.msg).join('\n');
      expect(msgs).toMatch(/Intent model failed: intent upstream exploded — using heuristic \(confidence 0\.20\)/);
      expect(trace.prompt_assembly.user).toContain('## PR intent (derived; confidence: low 20%');
      await app.close();
    });

    it('a missing intent API key is reported without leaking and the review still completes', async () => {
      // No openrouter provider injected and no key → ConfigError → heuristic fallback.
      const reviewLlm = new MockLLMProvider('openai', { structured: REVIEW_FIXTURE });
      const app = await buildApp({
        config: config(),
        db: pg.handle.db,
        overrides: {
          embedder: new MockEmbedder(),
          git: new MockGitClient({ diff: DIFF }),
          secrets: { get: async () => undefined },
          llm: { openai: reviewLlm },
        },
      });
      const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
      const agent = (
        await app.inject({
          method: 'POST',
          url: '/agents',
          payload: { name: 'NoKey', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
        })
      ).json();
      const body = (
        await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
      ).json();
      const runs = await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
      expect(runs[0]!.status).toBe('done');
      const trace = (await app.inject({ method: 'GET', url: `/runs/${body.runs[0].run_id}/trace` })).json();
      const msgs = trace.log.map((l: { msg: string }) => l.msg).join('\n');
      expect(msgs).toContain('Intent model failed: no API key for openrouter');
      expect(msgs).not.toMatch(/sk-/);
      await app.close();
    });
  });
});
