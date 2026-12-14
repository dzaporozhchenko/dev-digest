import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { PrBriefGenerateAccepted, PrBriefState, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { BriefRepository } from '../src/modules/brief/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const API_KEY = 'sk-or-test-key-DO-NOT-LOG-77aa';
const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';

/** Structured output / failure / gate switchable between runs. */
class ScriptedLLM extends MockLLMProvider {
  fail: Error | null = null;
  gate: Promise<void> | null = null;
  summary = 'Adds a thing.';
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    if (this.gate) await this.gate;
    if (this.fail) throw this.fail;
    const out = {
      summary: this.summary,
      risks: [
        {
          kind: 'security',
          title: 'Risky',
          explanation: 'Because.',
          severity: 'high',
          file_refs: [
            { file: 'src/a.ts', start_line: 2, end_line: 2 },
            { file: 'src/invented.ts', start_line: 1, end_line: 1 },
          ],
        },
      ],
      review_focus: [
        { file: 'src/a.ts', line: 2, reason: 'check' },
        { file: 'src/invented.ts', line: 1, reason: 'ghost' },
      ],
    };
    const data = (req.schema as { parse(v: unknown): T }).parse(out);
    return { data, model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.001, raw: '', attempts: 1 };
  }
}

d('brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    for (const a of apps) await a.close();
    await pg?.stop();
  });

  async function makeApp(
    llm: MockLLMProvider,
    nodeEnv: 'test' | 'development' = 'test',
    extra: { llm?: Record<string, MockLLMProvider>; key?: string | undefined; logLevel?: string } = {},
  ) {
    const key = 'key' in extra ? extra.key : API_KEY;
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: nodeEnv, ...(extra.logLevel ? { LOG_LEVEL: extra.logLevel } : {}) } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({}),
        github: new MockGitHubClient(),
        llm: extra.llm ?? { openai: llm },
        secrets: { get: async () => key },
      },
    });
    apps.push(app);
    return app;
  }

  async function addPr(name: string, ws = workspaceId, files = [{ path: 'src/a.ts', patch: PATCH }]) {
    const db = pg.handle.db;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 1,
        title: 'Add thing',
        author: 'dev',
        branch: 'f',
        base: 'main',
        headSha: 'sha-1',
      })
      .returning();
    for (const f of files) await db.insert(t.prFiles).values({ prId: pr!.id, path: f.path, additions: 1, deletions: 0, patch: f.patch });
    return pr!;
  }

  const get = async (app: FastifyInstance, id: string) =>
    (await app.inject({ method: 'GET', url: `/pulls/${id}/brief` })).json() as PrBriefState;
  const post = (app: FastifyInstance, id: string, remoteAddress?: string) =>
    app.inject({ method: 'POST', url: `/pulls/${id}/brief/generate`, ...(remoteAddress ? { remoteAddress } : {}) });
  const briefJobs = (prId: string) =>
    pg.handle.db
      .select()
      .from(t.jobs)
      .where(and(eq(t.jobs.kind, 'brief.generate'), sql`${t.jobs.payload}->>'prId' = ${prId}`));
  const briefRows = (prId: string) => pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
  const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured').length;

  async function waitIdle(app: FastifyInstance, id: string) {
    const start = Date.now();
    for (;;) {
      const s = await get(app, id);
      if (s.state !== 'generating') return s;
      if (Date.now() - start > 15_000) throw new Error('generation did not finish');
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  it('AC-2/3/6/8: POST is fast and idempotent while in flight; GET never calls the model', async () => {
    const llm = new ScriptedLLM('openai');
    let open!: () => void;
    llm.gate = new Promise((r) => (open = r));
    const app = await makeApp(llm);
    const pr = await addPr('b-lifecycle');

    expect(await get(app, pr.id)).toMatchObject({ state: 'none', job: null, brief: null, stale: false, last_attempt: null });
    expect(await briefJobs(pr.id)).toHaveLength(0);
    expect(structuredCalls(llm)).toBe(0);

    const t0 = Date.now();
    const [a, b] = await Promise.all([post(app, pr.id), post(app, pr.id)]);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(a.statusCode).toBe(202);
    const ja = a.json() as PrBriefGenerateAccepted;
    expect((b.json() as PrBriefGenerateAccepted).job_id).toBe(ja.job_id);
    expect(['queued', 'running']).toContain(ja.status);
    expect(await briefJobs(pr.id)).toHaveLength(1);
    expect((await get(app, pr.id)).state).toBe('generating');

    open();
    const done = await waitIdle(app, pr.id);
    expect(done.state).toBe('ready');
    expect(structuredCalls(llm)).toBe(1);

    await get(app, pr.id);
    await get(app, pr.id);
    expect(structuredCalls(llm)).toBe(1);
    expect(await briefJobs(pr.id)).toHaveLength(1);
  });

  it('AC-19/23/43: absent intent+blast still ready; invented paths dropped; no secret in record, jobs or GET', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp(llm);
    const pr = await addPr('b-ground');
    await post(app, pr.id);
    const s = await waitIdle(app, pr.id);
    expect(s.state).toBe('ready');
    expect(s.brief!.provenance.intent.status).toBe('absent');
    expect(s.brief!.provenance.blast.status).toBe('absent');
    expect(s.brief!.provenance.specs.status).toBe('absent');
    expect(s.brief!.grounding.refs_dropped).toBeGreaterThanOrEqual(1);
    expect(s.brief!.grounding.focus_dropped).toBeGreaterThanOrEqual(1);
    const stored = JSON.stringify((await briefRows(pr.id))[0]!.json);
    expect(stored).not.toContain('invented');
    for (const blob of [stored, JSON.stringify(await briefJobs(pr.id)), JSON.stringify(s)]) {
      expect(blob).not.toContain(API_KEY);
    }
  });

  it('AC-7/9/43: second success replaces (one row, later generated_at); failing 3rd run keeps it, reports llm_failed without the provider text', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp(llm);
    const pr = await addPr('b-replace');
    await post(app, pr.id);
    const first = await waitIdle(app, pr.id);
    await new Promise((r) => setTimeout(r, 10));
    llm.summary = 'Second summary.';
    await post(app, pr.id);
    const second = await waitIdle(app, pr.id);
    expect(await briefRows(pr.id)).toHaveLength(1);
    expect(second.brief!.summary).toBe('Second summary.');
    expect(second.brief!.generated_at > first.brief!.generated_at).toBe(true);

    llm.fail = Object.assign(new Error(`provider boom ${API_KEY}`), { status: 500 });
    await post(app, pr.id);
    const failed = await waitIdle(app, pr.id);
    expect(failed.state).toBe('ready');
    expect(failed.brief!.summary).toBe('Second summary.');
    expect(failed.last_attempt?.reason).toBe('llm_failed');
    const blob = JSON.stringify([failed, await briefJobs(pr.id)]);
    expect(blob).not.toContain(API_KEY);
    expect(blob).not.toContain('provider boom');
  });

  it('AC-9: no changed files → no_files, nothing stored', async () => {
    const app = await makeApp(new ScriptedLLM('openai'));
    const empty = await addPr('b-nofiles', workspaceId, []);
    await post(app, empty.id);
    const s = await waitIdle(app, empty.id);
    expect(s.last_attempt?.reason).toBe('no_files');
    expect(s.state).toBe('none');
  });

  it('AC-29: new head SHA → stale', async () => {
    const app = await makeApp(new ScriptedLLM('openai'));
    const pr = await addPr('b-stale');
    await post(app, pr.id);
    expect((await waitIdle(app, pr.id)).stale).toBe(false);
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'sha-2' }).where(eq(t.pullRequests.id, pr.id));
    expect((await get(app, pr.id)).stale).toBe(true);
  });

  it('AC-12: a job stuck for >90 s is reported job_failed and a new POST starts a new job', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp(llm);
    const pr = await addPr('b-stuck');
    const [stuck] = await pg.handle.db
      .insert(t.jobs)
      .values({
        workspaceId,
        kind: 'brief.generate',
        payload: { workspaceId, prId: pr.id },
        status: 'running',
        scheduledAt: new Date(Date.now() - 5 * 60_000),
      })
      .returning();
    const s = await get(app, pr.id);
    expect(s.state).toBe('none');
    expect(s.last_attempt?.reason).toBe('job_failed');
    const res = await post(app, pr.id);
    expect(res.statusCode).toBe(202);
    expect((res.json() as PrBriefGenerateAccepted).job_id).not.toBe(stuck!.id);
    expect((await waitIdle(app, pr.id)).state).toBe('ready');
  });

  it('AC-42: foreign and unknown PR → identical 404 for GET and POST', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp(llm);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const foreign = await addPr('b-foreign', other!.id);
    const unknown = '00000000-0000-4000-8000-000000000000';
    const bodies = [];
    for (const id of [foreign.id, unknown]) {
      for (const r of [await app.inject({ method: 'GET', url: `/pulls/${id}/brief` }), await post(app, id)]) {
        expect(r.statusCode).toBe(404);
        bodies.push(r.body);
      }
    }
    expect(new Set(bodies).size).toBe(1);
    expect(await briefJobs(foreign.id)).toHaveLength(0);
    expect(structuredCalls(llm)).toBe(0);
  });

  it('AC-42: the 11th POST within a minute is 429, even from different IPs (limiter keyed by workspace)', async () => {
    const llm = new ScriptedLLM('openai');
    llm.gate = new Promise(() => {}); // keep the job in flight; never resolves
    const app = await makeApp(llm, 'development');
    const pr = await addPr('b-limit');
    for (let i = 1; i <= 10; i++) expect((await post(app, pr.id, `10.0.0.${i}`)).statusCode).toBe(202);
    expect((await post(app, pr.id, '10.0.0.99')).statusCode).toBe(429);
  });

  it('AC-43: a provider error carrying a key never reaches the application log', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp(llm, 'test', { logLevel: 'info' });
    const lines: string[] = [];
    const log = app.log as unknown as Record<string, unknown>;
    for (const lvl of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
      vi.spyOn(log as never, lvl as never).mockImplementation(((...a: unknown[]) => {
        lines.push(JSON.stringify(a, (_k, v) => (v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v)));
      }) as never);
    }
    llm.fail = Object.assign(new Error(`upstream 401 for ${API_KEY}`), { status: 401 });
    const pr = await addPr('b-logleak');
    await post(app, pr.id);
    expect((await waitIdle(app, pr.id)).last_attempt?.reason).toBe('llm_failed');
    await app.container.jobs.onIdle();
    vi.restoreAllMocks();
    expect(lines.some((l) => l.includes('brief: model call'))).toBe(true); // capture is live, not vacuous
    expect(lines.join('\n')).not.toContain(API_KEY);
  });

  it('AC-43: attached-document content reaches the model but is not persisted; provenance holds the path only', async () => {
    const SENTINEL = 'SENTINEL-DOC-BODY-5f3a9c';
    const clone = await mkdtemp(join(tmpdir(), 'brief-it-clone-'));
    try {
      await mkdir(join(clone, 'docs'), { recursive: true });
      await writeFile(join(clone, 'docs/arch.md'), `# Arch\n${SENTINEL}\n`);
      const llm = new ScriptedLLM('openai');
      const app = await makeApp(llm);
      const agent = (
        await app.inject({
          method: 'POST',
          url: '/agents',
          payload: { name: 'Brief Doc Agent', provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.' },
        })
      ).json();
      await app.inject({ method: 'PUT', url: `/agents/${agent.id}`, payload: { context_docs: ['docs/arch.md'] } });
      const pr = await addPr('b-sentinel');
      await pg.handle.db.update(t.repos).set({ clonePath: clone }).where(eq(t.repos.id, pr.repoId));

      await post(app, pr.id);
      const s = await waitIdle(app, pr.id);
      expect(s.state).toBe('ready');
      expect(JSON.stringify(llm.calls)).toContain(SENTINEL); // the doc really was used as input
      expect(s.brief!.provenance.specs.status).toBe('used');
      expect(JSON.stringify(s.brief!.provenance.specs)).toContain('docs/arch.md');
      const stored = JSON.stringify((await briefRows(pr.id))[0]!.json);
      expect(stored).not.toContain(SENTINEL);
      expect(JSON.stringify(s)).not.toContain(SENTINEL);
      expect(JSON.stringify(await briefJobs(pr.id))).not.toContain(SENTINEL);
    } finally {
      await rm(clone, { recursive: true, force: true });
    }
  });

  it('AC-8: importing PRs (GET list + poll) enqueues no brief job and makes no model call', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp(llm);
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'b-import', fullName: 'acme/b-import' })
      .returning();
    const list = await app.inject({ method: 'GET', url: `/repos/${repo!.id}/pulls` });
    expect(list.statusCode).toBe(200);
    const pulls = list.json() as { id: string }[];
    expect(pulls.length).toBeGreaterThan(0);
    expect((await app.inject({ method: 'POST', url: `/repos/${repo!.id}/poll` })).statusCode).toBeLessThan(300);
    await app.container.jobs.onIdle();
    for (const p of pulls) {
      expect(await get(app, p.id)).toMatchObject({ state: 'none', job: null, last_attempt: null });
      expect(await briefJobs(p.id)).toHaveLength(0);
      expect(await briefRows(p.id)).toHaveLength(0);
    }
    expect(llm.calls).toHaveLength(0);
  });

  it('llm_unconfigured: no key for the resolved provider → reason llm_unconfigured, no model call', async () => {
    const other = new ScriptedLLM('anthropic'); // injected for a different provider only; risk_brief resolves to openai
    const app = await makeApp(other, 'test', { llm: { anthropic: other }, key: undefined });
    const pr = await addPr('b-unconfigured');
    await post(app, pr.id);
    const s = await waitIdle(app, pr.id);
    expect(s.state).toBe('none');
    expect(s.last_attempt?.reason).toBe('llm_unconfigured');
    expect(structuredCalls(other)).toBe(0);
  });

  describe('commitResult (transaction)', () => {
    async function setup(name: string) {
      const pr = await addPr(name);
      const repo = new BriefRepository(pg.handle.db);
      const mk = async (ageMs: number) =>
        (
          await pg.handle.db
            .insert(t.jobs)
            .values({
              workspaceId,
              kind: 'brief.generate',
              payload: { workspaceId, prId: pr.id },
              status: 'running',
              scheduledAt: new Date(Date.now() - ageMs),
            })
            .returning()
        )[0]!;
      return { pr, repo, oldJob: await mk(10_000), newJob: await mk(0) };
    }
    const json = async (prId: string) => (await briefRows(prId))[0]?.json as { n: number } | undefined;

    it('AC-7: a delayed old handler does not overwrite the newer brief', async () => {
      const { pr, repo, oldJob, newJob } = await setup('b-tx-old');
      expect(await repo.commitResult(workspaceId, pr.id, newJob.id, { n: 2 })).toBe('replaced');
      expect(await repo.commitResult(workspaceId, pr.id, oldJob.id, { n: 1 })).toBe('superseded');
      expect(await json(pr.id)).toEqual({ n: 2 });
      const [o] = await pg.handle.db.select().from(t.jobs).where(eq(t.jobs.id, oldJob.id));
      expect((o!.payload as { outcome: string }).outcome).toBe('superseded');
    });

    it('a stale old job cannot write even when no brief exists yet', async () => {
      const { pr, repo, oldJob } = await setup('b-tx-old-first');
      expect(await repo.commitResult(workspaceId, pr.id, oldJob.id, { n: 1 })).toBe('superseded');
      expect(await json(pr.id)).toBeUndefined();
    });

    it('wrong workspace writes nothing', async () => {
      const { pr, repo, newJob } = await setup('b-tx-ws');
      const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws-2' }).returning();
      expect(await repo.commitResult(other!.id, pr.id, newJob.id, { n: 1 })).toBe('superseded');
      expect(await json(pr.id)).toBeUndefined();
    });

    it('AC-9: an attempt-write failure rolls the brief upsert back', async () => {
      const { pr, repo, newJob } = await setup('b-tx-rollback');
      await repo.commitResult(workspaceId, pr.id, newJob.id, { n: 1 });
      await pg.handle.db.execute(sql`
        CREATE OR REPLACE FUNCTION brief_test_fail() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'attempt write failed'; END $$ LANGUAGE plpgsql`);
      await pg.handle.db.execute(sql`
        CREATE TRIGGER brief_test_fail BEFORE UPDATE ON jobs FOR EACH ROW
        WHEN (NEW.id = ${sql.raw(`'${newJob.id}'`)}::uuid) EXECUTE FUNCTION brief_test_fail()`);
      try {
        await expect(repo.commitResult(workspaceId, pr.id, newJob.id, { n: 2 })).rejects.toThrow();
      } finally {
        await pg.handle.db.execute(sql`DROP TRIGGER brief_test_fail ON jobs`);
      }
      expect(await json(pr.id)).toEqual({ n: 1 });
    });
  });
});
