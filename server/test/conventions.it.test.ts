import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { ConventionsService, ExtractionError } from '../src/modules/conventions/service.js';
import type {
  Convention,
  ConventionExtraction,
  ConventionList,
  Review,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const USERS_TS = [
  "import { db } from '../db';",
  '',
  'export async function getUser(id: string) {',
  '  const user = await db.users.find(id);',
  '  const posts = await db.posts.findMany({ userId: id });',
  '  return { user, posts };',
  '}',
].join('\n');
const REDIS_TS = "import Redis from 'ioredis';\nexport const redis = new Redis(config.redisUrl);\n";
const TSCONFIG = '{ "compilerOptions": { "strict": true } }\n';

const ASYNC_RULE = 'Use async/await instead of .then() chains';
const REDIS_RULE = 'Access Redis only through the src/lib/redis.ts singleton';

/** Model output: 2 grounded candidates + 3 that the evidence check must drop. */
const EXTRACTION: ConventionExtraction = {
  conventions: [
    { rule: ASYNC_RULE, evidence_path: 'src/api/users.ts', evidence_snippet: 'const user = await db.users.find(id);', confidence: 0.91 },
    { rule: REDIS_RULE, evidence_path: 'src/lib/redis.ts', evidence_snippet: 'export const redis = new Redis(config.redisUrl);', confidence: 0.8 },
    { rule: 'Ghost file rule', evidence_path: 'src/api/ghost.ts', evidence_snippet: 'export const ghost = makeGhost();', confidence: 0.7 },
    { rule: 'Invented snippet rule', evidence_path: 'src/api/users.ts', evidence_snippet: 'const user = await db.users.findOrFail(id);', confidence: 0.7 },
    { rule: 'Traversal rule', evidence_path: '../../.env', evidence_snippet: 'OPENAI_API_KEY=sk-secret-value', confidence: 0.9 },
  ],
};

const DIFF = `diff --git a/src/api/users.ts b/src/api/users.ts
--- a/src/api/users.ts
+++ b/src/api/users.ts
@@ -3,3 +3,4 @@
 export async function getUser(id: string) {
+  return db.users.find(id).then((u) => u);
   const user = await db.users.find(id);`;

const EMPTY_REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

/** LLM whose structured call always fails with a (normally retryable) 500. */
class FailingLLM extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    throw Object.assign(new Error('upstream exploded'), { status: 500 });
  }
}

/** LLM whose structured call times out the way the OpenAI SDK reports it. */
class TimingOutLLM extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    throw Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' });
  }
}

/** LLM that answers correctly, but only after `delayMs`. */
class SlowLLM extends MockLLMProvider {
  constructor(private delayMs: number) {
    super('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } });
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    await new Promise((r) => setTimeout(r, this.delayMs));
    return super.completeStructured(req);
  }
}

const structuredCalls = (llm: MockLLMProvider) =>
  llm.calls.filter((c) => c.method === 'completeStructured');

/**
 * Conventions extractor end to end: sampling via getConventionSamples (real
 * file_rank rows + a real clone dir), ONE mocked model call, evidence check in
 * code, accept/reject/edit, skill from accepted only, re-scan dedup, failure
 * reporting, and the saved skill reaching a review prompt.
 */
d('conventions (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let clone: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;

    clone = await mkdtemp(join(tmpdir(), 'conv-clone-'));
    await mkdir(join(clone, 'src/api'), { recursive: true });
    await mkdir(join(clone, 'src/lib'), { recursive: true });
    await writeFile(join(clone, 'src/api/users.ts'), USERS_TS);
    await writeFile(join(clone, 'src/api/users.test.ts'), 'it("x", () => {});\n');
    await writeFile(join(clone, 'src/lib/redis.ts'), REDIS_TS);
    await writeFile(join(clone, 'tsconfig.json'), TSCONFIG);
  });
  afterAll(async () => {
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  function makeApp(llm: MockLLMProvider) {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openai: llm },
      },
    });
  }

  async function makeRepo(name: string, opts: { ranked: boolean }) {
    const db = pg.handle.db;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath: clone })
      .returning();
    if (opts.ranked) {
      await db.insert(t.fileRank).values(
        [
          ['src/api/users.test.ts', 0.9],
          ['src/api/users.ts', 0.8],
          ['src/lib/redis.ts', 0.5],
        ].map(([filePath, rank]) => ({
          repoId: repo!.id,
          filePath: filePath as string,
          pagerank: rank as number,
          hotness: 0,
          rank: rank as number,
          percentile: 50,
        })),
      );
    }
    return repo!;
  }

  async function waitForRun(app: FastifyInstance, repoId: string): Promise<ConventionList> {
    const start = Date.now();
    for (;;) {
      const list = (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json() as ConventionList;
      const s = list.last_run?.status;
      if (s === 'done' || s === 'failed') return list;
      if (Date.now() - start > 10_000) throw new Error(`run did not finish: ${JSON.stringify(list.last_run)}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  it('extract → accept/reject/edit → skill from accepted only → re-scan does not duplicate', async () => {
    const llm = new MockLLMProvider('openai', {
      structuredBySchema: { ConventionExtraction: EXTRACTION },
      structured: EMPTY_REVIEW,
    });
    const app = await makeApp(llm);
    const repo = await makeRepo('conv-happy', { ranked: true });

    // Empty state: never run.
    const before = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/conventions` })).json();
    expect(before).toEqual({ candidates: [], last_run: null });

    const start = await app.inject({ method: 'POST', url: `/repos/${repo.id}/conventions/extract` });
    expect(start.statusCode).toBe(202);
    const list = await waitForRun(app, repo.id);

    // One model call; it saw configs + ranked sources (tests excluded by code).
    expect(structuredCalls(llm)).toHaveLength(1);
    const prompt = JSON.stringify((structuredCalls(llm)[0]!.req as StructuredRequest<unknown>).messages);
    expect(prompt).toContain('=== FILE: tsconfig.json (config)');
    expect(prompt).toContain('=== FILE: src/api/users.ts (source)');
    expect(prompt).not.toContain('users.test.ts');

    // Only grounded candidates were stored.
    expect(list.last_run).toMatchObject({ status: 'done', samples: 3, proposed: 5, kept: 2, error: null });
    expect(list.candidates.map((c) => c.rule)).toEqual([ASYNC_RULE, REDIS_RULE]);
    const [asyncC, redisC] = list.candidates as [Convention, Convention];
    expect(asyncC).toMatchObject({
      evidence_path: 'src/api/users.ts',
      evidence_snippet: '  const user = await db.users.find(id);',
      evidence_line_start: 4,
      evidence_line_end: 4,
      status: 'pending',
      accepted: false,
    });

    // Accept + edit one, reject the other.
    const edited = 'Always use async/await; never chain .then()';
    const acc = await app.inject({ method: 'PATCH', url: `/conventions/${asyncC.id}`, payload: { status: 'accepted', rule: edited } });
    expect(acc.statusCode).toBe(200);
    expect(acc.json()).toMatchObject({ status: 'accepted', accepted: true, rule: edited });
    await app.inject({ method: 'PATCH', url: `/conventions/${redisC.id}`, payload: { status: 'rejected' } });
    const badPatch = await app.inject({ method: 'PATCH', url: `/conventions/${asyncC.id}`, payload: {} });
    expect(badPatch.statusCode).toBe(422);

    // A rejected candidate cannot go into a skill.
    const body = `# conv-happy conventions\n\n- ${edited}`;
    const withRejected = await app.inject({
      method: 'POST',
      url: `/repos/${repo.id}/conventions/skills`,
      payload: { name: 'repo-conventions', description: 'House rules', body, convention_ids: [asyncC.id, redisC.id] },
    });
    expect(withRejected.statusCode).toBe(422);

    const created = await app.inject({
      method: 'POST',
      url: `/repos/${repo.id}/conventions/skills`,
      payload: { name: 'repo-conventions', description: 'House rules', body, convention_ids: [asyncC.id] },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      name: 'repo-conventions',
      type: 'convention',
      source: 'extracted',
      body,
      evidence_files: ['src/api/users.ts'],
    });
    const dup = await app.inject({
      method: 'POST',
      url: `/repos/${repo.id}/conventions/skills`,
      payload: { name: 'repo-conventions', description: 'Again', body, convention_ids: [asyncC.id] },
    });
    expect(dup.statusCode).toBe(422);

    // Re-scan: same model output; the accepted (edited) and the rejected rule stay single.
    await app.inject({ method: 'POST', url: `/repos/${repo.id}/conventions/extract` });
    const after = await waitForRun(app, repo.id);
    expect(structuredCalls(llm)).toHaveLength(2);
    expect(after.last_run?.job_id).not.toBe(list.last_run?.job_id);
    expect(after.candidates).toHaveLength(2);
    expect(after.candidates.map((c) => c.status).sort()).toEqual(['accepted', 'rejected']);
    expect(after.last_run?.kept).toBe(0);
    await app.close();
  });

  it('the extracted skill links to an agent and shows up in the review prompt and trace', async () => {
    const llm = new MockLLMProvider('openai', {
      structuredBySchema: { ConventionExtraction: EXTRACTION },
      structured: EMPTY_REVIEW,
    });
    const app = await makeApp(llm);
    const db = pg.handle.db;
    const repo = await makeRepo('conv-review', { ranked: true });
    await app.inject({ method: 'POST', url: `/repos/${repo.id}/conventions/extract` });
    const list = await waitForRun(app, repo.id);
    const accepted = list.candidates[0]!;
    await app.inject({ method: 'PATCH', url: `/conventions/${accepted.id}`, payload: { status: 'accepted' } });
    const skill = (
      await app.inject({
        method: 'POST',
        url: `/repos/${repo.id}/conventions/skills`,
        payload: {
          name: 'conv-review-conventions',
          description: 'House rules of conv-review',
          body: `# conv-review conventions\n\n- ${accepted.rule}`,
          convention_ids: [accepted.id],
        },
      })
    ).json();

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Conventions Agent', provider: 'openai', model: 'gpt-4.1', system_prompt: 'p' },
      })
    ).json();
    const link = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skills: [{ skill_id: skill.id, enabled: true }] },
    });
    expect(link.statusCode).toBe(200);

    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo.id,
        number: 11,
        title: 'Then chain',
        author: 'dev',
        branch: 'feat/then',
        base: 'main',
        headSha: 'abc123',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/api/users.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -3,3 +3,4 @@\n export async function getUser(id: string) {\n+  return db.users.find(id).then((u) => u);\n   const user = await db.users.find(id);',
    });
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId: agent.id } });
    expect(res.statusCode).toBe(200);
    await waitForPrRuns(db, pr!.id, { expected: 1 });
    const trace = (await app.inject({ method: 'GET', url: `/runs/${res.json().runs[0].run_id}/trace` })).json();
    expect(trace.prompt_assembly.skills_meta.map((m: { name: string }) => m.name)).toEqual(['conv-review-conventions']);
    expect(trace.prompt_assembly.skills).toContain(ASYNC_RULE);
    expect(trace.prompt_assembly.user).toContain('## Skills / rules');
    await app.close();
  });

  it('a failed model call is reported on the run and is not retried', async () => {
    const llm = new FailingLLM('openai');
    const app = await makeApp(llm);
    const repo = await makeRepo('conv-fail', { ranked: true });
    await app.inject({ method: 'POST', url: `/repos/${repo.id}/conventions/extract` });
    const list = await waitForRun(app, repo.id);
    expect(list.last_run).toMatchObject({ status: 'failed', error: 'upstream exploded' });
    expect(list.candidates).toEqual([]);
    expect(structuredCalls(llm)).toHaveLength(1);
    await app.close();
  });

  it('a model timeout fails the run with a clear message after exactly one call', async () => {
    const llm = new TimingOutLLM('openai');
    const app = await makeApp(llm);
    const repo = await makeRepo('conv-timeout', { ranked: true });
    await app.inject({ method: 'POST', url: `/repos/${repo.id}/conventions/extract` });
    const list = await waitForRun(app, repo.id);
    expect(list.last_run?.status).toBe('failed');
    expect(list.last_run?.error).toMatch(/did not answer within 240s/);
    expect(list.last_run?.error).toMatch(/Settings → Feature Models/);
    expect(structuredCalls(llm)).toHaveLength(1);
    // The extraction call carries its own budget for the provider to enforce.
    expect((structuredCalls(llm)[0]!.req as StructuredRequest<unknown>).timeoutMs).toBe(240_000);
    await app.close();
  });

  it('a model answer that arrives after the job deadline is discarded, not written', async () => {
    const llm = new SlowLLM(300);
    const app = await makeApp(llm);
    const repo = await makeRepo('conv-late', { ranked: true });
    const service = new ConventionsService(app.container, { modelTimeoutMs: 5_000, jobTimeoutMs: 100 });
    const jobId = '00000000-0000-4000-8000-0000000000aa';
    const run = service.runExtraction({ workspaceId, repoId: repo.id }, jobId);
    await expect(run).rejects.toBeInstanceOf(ExtractionError);
    await expect(run).rejects.toThrow(/late answer was discarded/);
    const rows = await pg.handle.db.select().from(t.conventions).where(eq(t.conventions.repoId, repo.id));
    expect(rows).toEqual([]);
    await app.close();
  });

  it('an unindexed repo fails with a clear message and never calls the model', async () => {
    const llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } });
    const app = await makeApp(llm);
    const repo = await makeRepo('conv-unindexed', { ranked: false });
    await app.inject({ method: 'POST', url: `/repos/${repo.id}/conventions/extract` });
    const list = await waitForRun(app, repo.id);
    expect(list.last_run?.status).toBe('failed');
    expect(list.last_run?.error).toMatch(/index the repo first/);
    expect(structuredCalls(llm)).toHaveLength(0);
    await app.close();
  });

  it('unknown repos and conventions are 404s', async () => {
    const app = await makeApp(new MockLLMProvider('openai'));
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await app.inject({ method: 'GET', url: `/repos/${missing}/conventions` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/repos/${missing}/conventions/extract` })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'PATCH', url: `/conventions/${missing}`, payload: { status: 'accepted' } })).statusCode,
    ).toBe(404);
    await app.close();
  });
});
