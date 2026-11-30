import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { IntentService } from '../src/modules/intent/service.js';
import type {
  IntentDerivation,
  PrIntentDetail,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DERIVATION: IntentDerivation = {
  intent: 'Add rate limiting to the public API',
  in_scope: ['limiter middleware', 'config flag'],
  out_of_scope: ['auth rewrite'],
  confidence: 0.99, // deliberately overconfident: the server must cap it
};

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** LLM whose structured call always fails with a (normally retryable) 500. */
class FailingLLM extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    throw Object.assign(new Error('upstream exploded'), { status: 500 });
  }
}

/** Answers correctly, but only after `delayMs` (keeps two derivations overlapping). */
class SlowLLM extends MockLLMProvider {
  constructor(private delayMs: number) {
    super('openai', { structuredBySchema: { IntentDerivation: DERIVATION } });
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    await new Promise((r) => setTimeout(r, this.delayMs));
    return super.completeStructured(req);
  }
}

const structuredCalls = (llm: MockLLMProvider) =>
  llm.calls.filter((c) => c.method === 'completeStructured');

d('intent layer (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    while (apps.length) await apps.pop()!.close();
  });

  let seq = 0;
  async function setupPr(over: { title?: string; body?: string | null; workspaceId?: string } = {}) {
    const name = `intent-api-${seq++}`;
    const ws = over.workspaceId ?? workspaceId;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 482,
        title: over.title ?? 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'a1b2c3d4',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body: over.body === undefined ? null : over.body,
      })
      .returning();
    await pg.handle.db.insert(t.prCommits).values({
      prId: pr!.id,
      sha: 'a1b2c3d4',
      message: 'Add limiter\n\nbody',
      author: 'marisa.koch',
    });
    return { repo: repo!, pr: pr! };
  }

  async function appWith(opts: {
    llm?: MockLLMProvider;
    gh?: MockGitHubClient;
    git?: MockGitClient;
    noGithubToken?: boolean;
  }) {
    const llm = opts.llm ?? new MockLLMProvider('openai', { structuredBySchema: { IntentDerivation: DERIVATION } });
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        llm: { openrouter: llm },
        git: opts.git ?? new MockGitClient({ diff: DIFF }),
        ...(opts.gh ? { github: opts.gh } : {}),
        ...(opts.noGithubToken ? { secrets: { get: async () => undefined } } : {}),
      },
    });
    apps.push(app);
    return { app, llm };
  }

  const derive = async (app: FastifyInstance, prId: string, force?: boolean) => {
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${prId}/intent/derive`,
      ...(force !== undefined ? { payload: { force } } : {}),
    });
    await app.container.jobs.onIdle();
    return res;
  };
  const getIntent = async (app: FastifyInstance, prId: string) =>
    (await app.inject({ method: 'GET', url: `/pulls/${prId}/intent` })).json() as PrIntentDetail | null;

  it('GET returns null before the first derivation', async () => {
    const { app } = await appWith({});
    const { pr } = await setupPr();
    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/intent` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toBeNull();
  });

  it('documented: issue + same-repo plan doc are read, external link is only recorded, confidence capped at 0.95', async () => {
    const gh = new MockGitHubClient({
      issues: { 12: { number: 12, title: 'Throttle abusive clients', body: 'We need limits.', state: 'open' } },
    });
    const git = new MockGitClient({ diff: DIFF, files: { 'docs/specs/rl.md': '# Spec\nLimit per key' } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { app, llm } = await appWith({ gh, git });
    const { pr } = await setupPr({
      body:
        'Rate limiting for the public API so abusive clients cannot overwhelm us.\n' +
        'Closes #12. Spec: [spec](docs/specs/rl.md). Design https://notion.so/team/page?token=SECRET123',
    });

    const res = await derive(app, pr.id, true);
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ status: 'queued' });
    expect(res.json().job_id).toBeTruthy();

    const intent = (await getIntent(app, pr.id))!;
    expect(intent.basis).toBe('documented');
    expect(intent.derivation).toBe('llm');
    expect(intent.confidence).toBe(0.95);
    expect(intent.intent).toBe(DERIVATION.intent);
    expect(intent.stale).toBe(false);
    expect(intent.head_sha).toBe('a1b2c3d4');
    expect(intent.tokens_in).toBe(100);
    expect(intent.cost_usd).toBeCloseTo(0.001, 6);
    const kinds = Object.fromEntries(intent.sources.map((s) => [`${s.kind}:${s.ref}`, s.status]));
    expect(kinds['linked_issue:#12']).toBe('used');
    expect(kinds['plan_doc:docs/specs/rl.md']).toBe('used');
    expect(kinds['external_link:notion.so']).toBe('skipped');
    expect(gh.issueReads).toEqual([12]);
    expect(gh.fileReads).toHaveLength(0); // served from git objects
    // external URL never fetched, token never persisted
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('notion.so'))).toBe(false);
    expect(JSON.stringify(intent)).not.toContain('SECRET123');
    expect(structuredCalls(llm)).toHaveLength(1);
    // the model saw the issue text, fenced
    const req = structuredCalls(llm)[0]!.req as StructuredRequest<unknown>;
    expect(req.messages[1]!.content).toContain('Throttle abusive clients');
    expect(req.messages[1]!.content).toContain('<untrusted source="intent-source:linked_issue">');
    expect(req.temperature).toBe(0);
  });

  it('plan doc falls back to the GitHub contents API when git cannot serve it; foreign repo issue is skipped', async () => {
    const gh = new MockGitHubClient({ fileContents: { 'docs/plans/x.md': 'plan text' } });
    const { app } = await appWith({ gh });
    const { pr } = await setupPr({
      body: 'Implements the plan in `docs/plans/x.md`; closes other/repo#5 and relates to #9.',
    });
    await derive(app, pr.id, true);
    const intent = (await getIntent(app, pr.id))!;
    const by = (k: string) => intent.sources.find((s) => `${s.kind}:${s.ref}` === k);
    expect(by('plan_doc:docs/plans/x.md')?.status).toBe('used');
    expect(gh.fileReads).toEqual([{ path: 'docs/plans/x.md', ref: 'a1b2c3d4' }]);
    expect(by('linked_issue:other/repo#5')).toMatchObject({ status: 'skipped', reason: 'other repository' });
    expect(gh.issueReads).toEqual([9]); // never the foreign one
  });

  it('inferred: only title/indirect signals → confidence capped at 0.45', async () => {
    const { app } = await appWith({});
    const { pr } = await setupPr({ body: 'wip' });
    await derive(app, pr.id, true);
    const intent = (await getIntent(app, pr.id))!;
    expect(intent.basis).toBe('inferred');
    expect(intent.confidence).toBe(0.45);
  });

  it('no GitHub token: issue is unresolved, intent still derived', async () => {
    const { app } = await appWith({ noGithubToken: true });
    const { pr } = await setupPr({ body: 'Fixes #3 — please see the long explanation here in the PR.' });
    await derive(app, pr.id, true);
    const intent = (await getIntent(app, pr.id))!;
    expect(intent.sources.find((s) => s.kind === 'linked_issue')).toMatchObject({
      status: 'unresolved',
      reason: 'no GitHub token',
    });
    expect(intent.derivation).toBe('llm');
  });

  it('model 500: exactly one call, heuristic fallback at 0.2, job does not fail', async () => {
    const llm = new FailingLLM('openai');
    const { app } = await appWith({ llm });
    const { pr } = await setupPr({ body: 'Fixes #3 and a long enough description for documentation.' });
    await derive(app, pr.id, true);
    expect(structuredCalls(llm)).toHaveLength(1);
    const intent = (await getIntent(app, pr.id))!;
    expect(intent.derivation).toBe('heuristic');
    expect(intent.confidence).toBe(0.2);
    expect(intent.intent).toBe('Add rate limiting');
    expect(intent.in_scope).toEqual(['src/']);
    const [job] = await pg.handle.db.select().from(t.jobs).where(eq(t.jobs.kind, 'intent.derive')).limit(1);
    expect(job!.status).toBe('done'); // the heuristic is a result, not a job failure
  });

  it('cache: no second call without force; force and a changed body re-derive', async () => {
    const { app, llm } = await appWith({});
    const { pr } = await setupPr({ body: 'First version of the description, long enough.' });

    await derive(app, pr.id, false);
    expect(structuredCalls(llm)).toHaveLength(1);
    await derive(app, pr.id); // no body at all → force defaults to false
    expect(structuredCalls(llm)).toHaveLength(1);
    await derive(app, pr.id, true);
    expect(structuredCalls(llm)).toHaveLength(2);

    // PR body changes → stale until re-derived
    await pg.handle.db
      .update(t.pullRequests)
      .set({ body: 'Second version of the description, long enough.' })
      .where(eq(t.pullRequests.id, pr.id));
    expect((await getIntent(app, pr.id))!.stale).toBe(true);
    await derive(app, pr.id, false);
    expect(structuredCalls(llm)).toHaveLength(3);
    expect((await getIntent(app, pr.id))!.stale).toBe(false);
  });

  it('tenancy: another workspace PR is a 404 and cannot be derived', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const { pr } = await setupPr({ workspaceId: other!.id });
    const { app, llm } = await appWith({});
    expect((await app.inject({ method: 'GET', url: `/pulls/${pr.id}/intent` })).statusCode).toBe(404);
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/intent/derive`, payload: { force: true } });
    expect(res.statusCode).toBe(404);
    expect(structuredCalls(llm)).toHaveLength(0);
  });

  it('rejects a malformed id / body with 422', async () => {
    const { app } = await appWith({});
    expect((await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/intent' })).statusCode).toBe(422);
    const { pr } = await setupPr();
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/intent/derive`,
      payload: { force: 'yes' },
    });
    expect(res.statusCode).toBe(422);
  });

  it('a heuristic result is not a cache hit (retried once), an llm result is (0 calls)', async () => {
    const { pr } = await setupPr({ body: 'A long enough description so the intent is documented.' });

    const failing = new FailingLLM('openai');
    const { app: app1 } = await appWith({ llm: failing });
    await derive(app1, pr.id, false);
    await derive(app1, pr.id, false); // same hash, but the stored result is a heuristic
    expect(structuredCalls(failing)).toHaveLength(2);
    expect((await getIntent(app1, pr.id))!.derivation).toBe('heuristic');
    expect((await getIntent(app1, pr.id))!.stale).toBe(false);

    const { app: app2, llm: good } = await appWith({});
    await derive(app2, pr.id, false); // heuristic → exactly one call, now llm
    expect(structuredCalls(good)).toHaveLength(1);
    expect((await getIntent(app2, pr.id))!.derivation).toBe('llm');
    await derive(app2, pr.id, false); // llm result → cache hit
    expect(structuredCalls(good)).toHaveLength(1);
  });

  it('concurrent derivations from different service instances share one model call', async () => {
    const slow = new SlowLLM(150);
    const { app } = await appWith({ llm: slow });
    const { pr, repo } = await setupPr({ body: 'A long enough description so the intent is documented.' });
    const pull = (await app.container.reviewRepo.getPull(workspaceId, pr.id))!;
    const diff = await app.container.git.diff({ owner: repo.owner, name: repo.name }, 'main', pull.headSha);

    const a = new IntentService(app.container);
    const b = new IntentService(app.container); // e.g. the review executor's own instance
    const [ra, rb] = await Promise.all([
      a.ensureIntent(workspaceId, pull, repo, diff),
      b.ensureIntent(workspaceId, pull, repo, diff),
    ]);
    expect(structuredCalls(slow)).toHaveLength(1);
    expect(ra?.derived_at).toBe(rb?.derived_at);
  });
});
