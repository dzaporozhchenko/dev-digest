import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { RunDetail, type Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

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
  ],
};

d('GET /runs/:id (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const app = () =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openai: new MockLLMProvider('openai', { structured: REVIEW_FIXTURE }) },
      },
    });

  async function addPr(ws: string) {
    const name = `runs-lookup-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 1,
        title: 'Add config',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: 'a1b2c3d4',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/config.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
    });
    return pr!;
  }

  it('running run → review null', async () => {
    const pr = await addPr(workspaceId);
    // buildApp reaps orphaned 'running' rows on boot, so build it BEFORE inserting one.
    const a = await app();
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'running', provider: 'openai', model: 'gpt-4.1' })
      .returning();
    const res = await a.inject({ method: 'GET', url: `/runs/${run!.id}` });
    expect(res.statusCode).toBe(200);
    const body = RunDetail.parse(res.json());
    expect(body.run.status).toBe('running');
    expect(body.run.pr_id).toBe(pr.id);
    expect(body.review).toBeNull();
    await a.close();
  });

  it('failed run → status + error, review null', async () => {
    const pr = await addPr(workspaceId);
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'failed', error: 'boom' })
      .returning();
    const a = await app();
    const body = RunDetail.parse((await a.inject({ method: 'GET', url: `/runs/${run!.id}` })).json());
    expect(body.run.status).toBe('failed');
    expect(body.run.error).toBe('boom');
    expect(body.review).toBeNull();
    await a.close();
  });

  it('done run → review with grounded findings', async () => {
    const pr = await addPr(workspaceId);
    const a = await app();
    const agent = (
      await a.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'RunsLookup', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    const started = (
      await a.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = started.runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const res = await a.inject({ method: 'GET', url: `/runs/${runId}` });
    expect(res.statusCode).toBe(200);
    const body = RunDetail.parse(res.json());
    expect(body.run.status).toBe('done');
    expect(body.run.agent_name).toBe('RunsLookup');
    expect(body.review?.run_id).toBe(runId);
    expect(body.review?.verdict).toBe('request_changes');
    expect(body.review?.findings).toHaveLength(1);
    expect(body.review?.findings[0]?.start_line).toBe(11);
    await a.close();
  });

  it('tenancy: a run in another workspace and an unknown run are 404', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-runs' }).returning();
    const pr = await addPr(other!.id);
    const a = await app();
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId: other!.id, prId: pr.id, status: 'running' })
      .returning();
    expect((await a.inject({ method: 'GET', url: `/runs/${run!.id}` })).statusCode).toBe(404);
    expect(
      (await a.inject({ method: 'GET', url: '/runs/00000000-0000-4000-8000-000000000000' })).statusCode,
    ).toBe(404);
    await a.close();
  });

  it('422 for a non-uuid id', async () => {
    const a = await app();
    expect((await a.inject({ method: 'GET', url: '/runs/not-a-uuid' })).statusCode).toBe(422);
    await a.close();
  });
});
