import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Review, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';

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

const REVIEW: Review = {
  verdict: 'request_changes',
  summary: 's',
  score: 40,
  findings: [
    {
      id: 'f1',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'r',
      suggestion: null,
      confidence: 0.9,
      kind: 'finding',
    },
  ],
};

const EXP = { kind: 'must_find' as const, file: 'src/config.ts', start_line: 11, end_line: 11 };
const caseBody = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  input_diff: DIFF,
  input_meta: { title: 'Add key', body: null },
  expectations: [EXP],
  ...over,
});

/** Fails every call whose diff mentions the marker; otherwise answers normally. */
class FlakyLLM extends MockLLMProvider {
  constructor(private failOn: (req: StructuredRequest<unknown>) => boolean) {
    super('openai', { structured: REVIEW });
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (this.failOn(req as StructuredRequest<unknown>)) {
      this.calls.push({ method: 'completeStructured', req });
      throw new Error('model down');
    }
    return super.completeStructured(req);
  }
}
class NoCostLLM extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const r = await super.completeStructured(req);
    return { ...r, costUsd: null } as StructuredResult<T>;
  }
}

d('eval pipeline (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ws: string;
  const apps: FastifyInstance[] = [];
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [w] = await pg.handle.db.select().from(t.workspaces);
    ws = w!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  async function appWith(llm: MockLLMProvider = new MockLLMProvider('openai', { structured: REVIEW }), git?: MockGitClient) {
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { llm: { openrouter: llm }, git: git ?? new MockGitClient({ diff: DIFF }) },
    });
    apps.push(app);
    return app;
  }
  const db = () => pg.handle.db;

  async function newAgent(workspaceId = ws) {
    const [a] = await db()
      .insert(t.agents)
      .values({ workspaceId, name: `eval-agent-${seq++}`, provider: 'openrouter', model: 'm', systemPrompt: 'be careful' })
      .returning();
    return a!;
  }
  async function newFinding(over: { agentId: string | null; accepted?: boolean; dismissed?: boolean; workspaceId?: string }) {
    const w = over.workspaceId ?? ws;
    const name = `eval-repo-${seq++}`;
    const [repo] = await db().insert(t.repos).values({ workspaceId: w, owner: 'acme', name, fullName: `acme/${name}` }).returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({ workspaceId: w, repoId: repo!.id, number: 1, title: 'Add key', author: 'dev', branch: 'f', base: 'main', headSha: 'a1b2c3d4' })
      .returning();
    const [rev] = await db()
      .insert(t.reviews)
      .values({ workspaceId: w, prId: pr!.id, agentId: over.agentId, kind: 'review', verdict: 'comment', summary: 's', score: 50, model: 'm' })
      .returning();
    const [f] = await db()
      .insert(t.findings)
      .values({
        reviewId: rev!.id, file: 'src/config.ts', startLine: 11, endLine: 11, severity: 'HIGH', category: 'security',
        title: 'Hardcoded key', rationale: 'r', confidence: 0.9,
        acceptedAt: over.accepted ? new Date() : null,
        dismissedAt: over.dismissed ? new Date() : null,
      })
      .returning();
    return f!;
  }
  const post = (app: FastifyInstance, url: string, payload?: unknown) => app.inject({ method: 'POST', url, payload: payload as object });
  const get = (app: FastifyInstance, url: string) => app.inject({ method: 'GET', url });

  it('draft: accepted → must_find, dismissed → must_not_flag, writes nothing (AC-2, AC-3)', async () => {
    const agent = await newAgent();
    const acc = await newFinding({ agentId: agent.id, accepted: true });
    const dis = await newFinding({ agentId: agent.id, dismissed: true });
    const app = await appWith();
    const a = (await get(app, `/findings/${acc.id}/eval-draft`)).json();
    expect(a.expectations).toHaveLength(1);
    expect(a.expectations[0].kind).toBe('must_find');
    expect(a.requires_confirmation).toBe(false);
    expect(a.agent_id).toBe(agent.id);
    const b = (await get(app, `/findings/${dis.id}/eval-draft`)).json();
    expect(b.expectations[0].kind).toBe('must_not_flag');
    expect(b.requires_confirmation).toBe(true);
    expect(await db().select().from(t.evalCases).where(eq(t.evalCases.agentId, agent.id))).toHaveLength(0);
  });

  it('draft rejects undecided / agent-less findings with 422 and unknown workspace with 404 (AC-51, AC-44)', async () => {
    const agent = await newAgent();
    const undecided = await newFinding({ agentId: agent.id });
    const agentless = await newFinding({ agentId: null, accepted: true });
    const [w2] = await db().insert(t.workspaces).values({ name: `ws-${seq++}`, slug: `ws-${seq++}` } as never).returning();
    const foreign = await newFinding({ agentId: null, accepted: true, workspaceId: w2!.id });
    const app = await appWith();
    expect((await get(app, `/findings/${undecided.id}/eval-draft`)).statusCode).toBe(422);
    expect((await get(app, `/findings/${agentless.id}/eval-draft`)).statusCode).toBe(422);
    expect((await get(app, `/findings/${foreign.id}/eval-draft`)).statusCode).toBe(404);
  });

  it('draft with a failing git and no pr_files → error, no rows (AC-5)', async () => {
    const agent = await newAgent();
    const f = await newFinding({ agentId: agent.id, accepted: true });
    const git = new MockGitClient({ diff: '' });
    const app = await appWith(undefined, git);
    const res = await get(app, `/findings/${f.id}/eval-draft`);
    expect(res.statusCode).toBe(502);
    expect(await db().select().from(t.evalCases).where(eq(t.evalCases.agentId, agent.id))).toHaveLength(0);
  });

  it('create from finding persists under the agent; second create → 409 with case id (AC-4, AC-7)', async () => {
    const agent = await newAgent();
    const f = await newFinding({ agentId: agent.id, accepted: true });
    const other = await newAgent();
    const app = await appWith();
    const body = caseBody('from-finding', { source_finding_id: f.id });
    expect((await post(app, `/agents/${other.id}/eval-cases`, body)).statusCode).toBe(422);
    const ok = await post(app, `/agents/${agent.id}/eval-cases`, body);
    expect(ok.statusCode).toBe(201);
    const dup = await post(app, `/agents/${agent.id}/eval-cases`, { ...body, name: 'other-name' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.details.case_id).toBe(ok.json().id);
    const list = (await get(app, `/agents/${agent.id}/eval-cases`)).json();
    expect(list.map((c: { id: string }) => c.id)).toEqual([ok.json().id]);
    expect(list[0].source_finding_id).toBe(f.id);
    // The draft now points at the existing case.
    expect((await get(app, `/findings/${f.id}/eval-draft`)).json().existing_case_id).toBe(ok.json().id);
  });

  it('validation: dup name 409, empty name/expectations 422, out-of-hunk names the index, update round-trips (AC-8, AC-11, AC-12)', async () => {
    const agent = await newAgent();
    const app = await appWith();
    const url = `/agents/${agent.id}/eval-cases`;
    const first = await post(app, url, caseBody('one'));
    expect(first.statusCode).toBe(201);
    const dup = await post(app, url, caseBody('one'));
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.details.case_id).toBe(first.json().id);
    expect((await post(app, url, caseBody('  '))).statusCode).toBe(422);
    expect((await post(app, url, caseBody('x', { expectations: [] }))).statusCode).toBe(422);
    expect((await post(app, url, caseBody('x', { input_diff: 'not a diff' }))).json().error.details.field).toBe('input_diff');
    const oob = await post(app, url, caseBody('x', { expectations: [EXP, { ...EXP, start_line: 99, end_line: 99 }] }));
    expect(oob.statusCode).toBe(422);
    expect(oob.json().error.details).toEqual({ field: 'expectations', index: 1 });
    const upd = await app.inject({ method: 'PUT', url: `/eval-cases/${first.json().id}`, payload: caseBody('renamed') });
    expect(upd.statusCode).toBe(200);
    expect(upd.json().name).toBe('renamed');
  });

  it('run: queued row with snapshot, executes, scores, history + detail (AC-16, AC-20, AC-25, AC-33)', async () => {
    const agent = await newAgent();
    const llm = new MockLLMProvider('openai', { structured: REVIEW });
    const app = await appWith(llm);
    await post(app, `/agents/${agent.id}/eval-cases`, caseBody('a'));
    const res = await post(app, `/agents/${agent.id}/eval-runs`);
    expect(res.statusCode).toBe(202);
    const { run_id, status } = res.json();
    expect(status).toBe('queued');
    const [row] = await db().select().from(t.evalRuns).where(eq(t.evalRuns.id, run_id));
    expect(row!.casesTotal).toBe(1);
    expect(row!.agentVersion).toBe(agent.version);
    expect(row!.datasetVersion).toHaveLength(12);
    await app.container.jobs.onIdle();
    const detail = (await get(app, `/eval-runs/${run_id}`)).json();
    expect(detail.status).toBe('done');
    expect(detail.recall).toBe(1);
    expect(detail.passed).toBe(1);
    expect(detail.config.system_prompt).toBe('be careful');
    expect(detail.config.skill_blocks).toBeUndefined();
    expect(detail.results[0].status).toBe('pass');
    // scoring adds no LLM calls: exactly one engine call for one case
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    const list = (await get(app, `/agents/${agent.id}/eval-runs`)).json();
    expect(list.map((r: { id: string }) => r.id)).toEqual([run_id]);
    expect((await get(app, `/agents/${agent.id}/eval-cases`)).json()[0].last_result.status).toBe('pass');
  });

  it('run limits and single active run (AC-18, AC-19)', async () => {
    const agent = await newAgent();
    const app = await appWith();
    const none = await post(app, `/agents/${agent.id}/eval-runs`);
    expect(none.statusCode).toBe(422);
    expect(none.json().error.details).toMatchObject({ count: 0, limit: 100 });
    await post(app, `/agents/${agent.id}/eval-cases`, caseBody('a'));
    const [active] = await db()
      .insert(t.evalRuns)
      .values({
        workspaceId: ws, agentId: agent.id, status: 'running', agentVersion: 1, provider: 'openrouter', model: 'm',
        datasetVersion: 'x', configSnapshot: {}, casesSnapshot: [],
      })
      .returning();
    const res = await post(app, `/agents/${agent.id}/eval-runs`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.details.run_id).toBe(active!.id);
  });

  it('one failing case → partial; all failing → failed (AC-21)', async () => {
    const agent = await newAgent();
    const bad = DIFF.replace('stripeKey', 'BOOM');
    const llm = new FlakyLLM((req) => JSON.stringify(req).includes('BOOM'));
    const app = await appWith(llm);
    await post(app, `/agents/${agent.id}/eval-cases`, caseBody('good'));
    await post(app, `/agents/${agent.id}/eval-cases`, caseBody('bad', { input_diff: bad }));
    const r1 = (await post(app, `/agents/${agent.id}/eval-runs`)).json().run_id;
    await app.container.jobs.onIdle();
    const d1 = (await get(app, `/eval-runs/${r1}`)).json();
    expect(d1.status).toBe('partial');
    expect(d1.cases_errored).toBe(1);
    expect(d1.results.find((r: { status: string }) => r.status === 'error').error).toContain('model down');

    const agent2 = await newAgent();
    const app2 = await appWith(new FlakyLLM(() => true));
    await post(app2, `/agents/${agent2.id}/eval-cases`, caseBody('only'));
    const r2 = (await post(app2, `/agents/${agent2.id}/eval-runs`)).json().run_id;
    await app2.container.jobs.onIdle();
    expect((await get(app2, `/eval-runs/${r2}`)).json().status).toBe('failed');
  });

  it('unknown cost → run cost null (AC-23)', async () => {
    const agent = await newAgent();
    const app = await appWith(new NoCostLLM('openai', { structured: REVIEW }));
    await post(app, `/agents/${agent.id}/eval-cases`, caseBody('a'));
    const id = (await post(app, `/agents/${agent.id}/eval-runs`)).json().run_id;
    await app.container.jobs.onIdle();
    expect((await get(app, `/eval-runs/${id}`)).json().cost_usd).toBeNull();
  });

  it('deleting a case keeps past run detail; dataset version changes (AC-14)', async () => {
    const agent = await newAgent();
    const app = await appWith();
    const c1 = (await post(app, `/agents/${agent.id}/eval-cases`, caseBody('a'))).json();
    await post(app, `/agents/${agent.id}/eval-cases`, caseBody('b', { input_meta: { title: 'other', body: null } }));
    const r1 = (await post(app, `/agents/${agent.id}/eval-runs`)).json().run_id;
    await app.container.jobs.onIdle();
    const before = (await get(app, `/eval-runs/${r1}`)).json();
    expect((await app.inject({ method: 'DELETE', url: `/eval-cases/${c1.id}` })).statusCode).toBe(200);
    expect((await get(app, `/eval-runs/${r1}`)).json()).toEqual(before);
    const r2 = (await post(app, `/agents/${agent.id}/eval-runs`)).json().run_id;
    await app.container.jobs.onIdle();
    expect((await get(app, `/eval-runs/${r2}`)).json().dataset_version).not.toBe(before.dataset_version);
  });

  it('editing a case mid-run does not change the run (AC-24)', async () => {
    const agent = await newAgent();
    const app = await appWith();
    const c = (await post(app, `/agents/${agent.id}/eval-cases`, caseBody('a'))).json();
    const id = (await post(app, `/agents/${agent.id}/eval-runs`)).json().run_id;
    await app.inject({ method: 'PUT', url: `/eval-cases/${c.id}`, payload: caseBody('a', { input_meta: { title: 'edited', body: null } }) });
    await app.container.jobs.onIdle();
    expect((await get(app, `/eval-runs/${id}`)).json().results[0].case_snapshot.input_meta.title).toBe('Add key');
  });

  it('overview: agents with cases, recent runs ≤ 20 newest first (AC-41, AC-42)', async () => {
    const agent = await newAgent();
    const app = await appWith();
    await post(app, `/agents/${agent.id}/eval-cases`, caseBody('a'));
    await post(app, `/agents/${agent.id}/eval-runs`);
    await app.container.jobs.onIdle();
    for (let i = 0; i < 21; i++)
      await db().insert(t.evalRuns).values({
        workspaceId: ws, agentId: agent.id, status: 'failed', agentVersion: 1, provider: 'openrouter', model: 'm',
        datasetVersion: 'x', configSnapshot: {}, casesSnapshot: [],
      });
    const ov = (await get(app, '/eval/overview')).json();
    expect(ov.recent_runs).toHaveLength(20);
    const times = ov.recent_runs.map((r: { started_at: string }) => r.started_at);
    expect([...times].sort().reverse()).toEqual(times);
    const card = ov.agents.find((a: { agent_id: string }) => a.agent_id === agent.id);
    expect(card.case_count).toBe(1);
    expect(card.latest_run.status).toBe('done');
  });

  it('cross-workspace ids are not found (AC-44)', async () => {
    const [w2] = await db().insert(t.workspaces).values({ name: `ws-${seq++}`, slug: `ws-${seq++}` } as never).returning();
    const foreign = await newAgent(w2!.id);
    const app = await appWith();
    expect((await get(app, `/agents/${foreign.id}/eval-cases`)).statusCode).toBe(404);
    expect((await post(app, `/agents/${foreign.id}/eval-runs`)).statusCode).toBe(404);
    const [run] = await db().insert(t.evalRuns).values({
      workspaceId: w2!.id, agentId: foreign.id, status: 'done', agentVersion: 1, provider: 'openrouter', model: 'm',
      datasetVersion: 'x', configSnapshot: {}, casesSnapshot: [],
    }).returning();
    expect((await get(app, `/eval-runs/${run!.id}`)).statusCode).toBe(404);
  });

  it('boot reaps queued/running runs as interrupted (AC-22)', async () => {
    const agent = await newAgent();
    await appWith(); // build first, then insert (INSIGHTS 2026-12-06)
    const [run] = await db().insert(t.evalRuns).values({
      workspaceId: ws, agentId: agent.id, status: 'running', agentVersion: 1, provider: 'openrouter', model: 'm',
      datasetVersion: 'x', configSnapshot: {}, casesSnapshot: [],
    }).returning();
    await appWith();
    const [after] = await db().select().from(t.evalRuns).where(eq(t.evalRuns.id, run!.id));
    expect(after!.status).toBe('failed');
    expect(after!.error).toBe('interrupted');
  });
});
