import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { OnboardingTourState, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { emptyFacts, emptyGraph, indexState, synthState } from './helpers/onboarding-fixture.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { IndexState, RepoFacts, RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const ENV_SECRET = 'SUPER_SECRET_ENV_VALUE_9f3a';
const API_KEY = 'sk-or-test-key-DO-NOT-LOG-77aa';

const output = (arch: string) => ({
  architecture_md: arch,
  critical_path_notes: [],
  how_to_run: { intro_md: null, step_notes: [] },
  reading_notes: [],
  first_tasks: [],
});

/** Mock whose structured output (or failure) can be switched between runs. */
class ScriptedLLM extends MockLLMProvider {
  arch = 'First architecture text.';
  fail = false;
  gate: Promise<void> | null = null;
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    if (this.gate) await this.gate;
    if (this.fail) throw Object.assign(new Error('upstream exploded'), { status: 500 });
    const parsed = (req.schema as { parse(v: unknown): T }).parse(output(this.arch));
    return { data: parsed, model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.001, raw: '', attempts: 1 };
  }
}

/** Counting facade fake: only the four methods the onboarding service uses. */
function fakeIntel(over: { state?: IndexState; facts?: RepoFacts } = {}) {
  const f = {
    state: over.state ?? indexState({ lastIndexedSha: 'sha-1' }),
    facts: over.facts ?? emptyFacts(),
    getIndexState: vi.fn(async () => f.state),
    getRepoFacts: vi.fn(async () => f.facts),
    getGraphFacts: vi.fn(async () => emptyGraph()),
    getEndpointFacts: vi.fn(async () => []),
  };
  const calls = () =>
    f.getIndexState.mock.calls.length +
    f.getRepoFacts.mock.calls.length +
    f.getGraphFacts.mock.calls.length +
    f.getEndpointFacts.mock.calls.length;
  return Object.assign(f, { calls, asIntel: () => f as unknown as RepoIntel });
}

d('onboarding (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let clone: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;
    clone = await mkdtemp(join(tmpdir(), 'onb-clone-'));
    await mkdir(join(clone, 'src'), { recursive: true });
    await writeFile(join(clone, 'README.md'), '# Demo\nA demo repo.\n');
    await writeFile(join(clone, 'package.json'), JSON.stringify({ name: 'demo', scripts: { dev: 'node src/index.js' } }));
    await writeFile(join(clone, '.env.example'), `DATABASE_URL=${ENV_SECRET}\nPORT=3000\n`);
    await writeFile(join(clone, 'src/index.js'), 'console.log(1);\n');
  });
  afterAll(async () => {
    for (const a of apps) await a.close();
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  async function makeApp(opts: {
    llm?: MockLLMProvider;
    intel?: RepoIntel;
    env?: Record<string, string>;
    noKey?: boolean;
  }) {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', ...opts.env } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({}),
        ...(opts.llm ? { llm: { openrouter: opts.llm } } : {}),
        ...(opts.intel ? { repoIntel: opts.intel } : {}),
        ...(opts.noKey ? { secrets: { get: async () => undefined } } : { secrets: { get: async () => API_KEY } }),
      },
    });
    apps.push(app);
    return app;
  }

  async function makeRepo(name: string, ws = workspaceId, clonePath: string | null = clone) {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}`, clonePath })
      .returning();
    return repo!;
  }

  const get = async (app: FastifyInstance, id: string) =>
    (await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).json() as OnboardingTourState;

  async function post(app: FastifyInstance, id: string) {
    const res = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
    return { res, body: res.json() as { job_id: string; status: string } };
  }

  async function waitIdle(app: FastifyInstance, id: string) {
    const start = Date.now();
    for (;;) {
      const s = await get(app, id);
      if (s.state !== 'generating') return s;
      if (Date.now() - start > 15_000) throw new Error('generation did not finish');
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  const jobsFor = (repoId: string) =>
    pg.handle.db
      .select()
      .from(t.jobs)
      .where(and(eq(t.jobs.kind, 'onboarding.generate'), sql`${t.jobs.payload}->>'repoId' = ${repoId}`));

  it('GET before any run → none, no job; POST → 202 and a second POST returns the same job', async () => {
    const llm = new ScriptedLLM('openai');
    llm.gate = new Promise((r) => setTimeout(r, 300));
    const app = await makeApp({ llm, intel: fakeIntel().asIntel() });
    const repo = await makeRepo('onb-lifecycle');

    expect(await get(app, repo.id)).toEqual({ state: 'none', job: null, tour: null, stale: false, last_attempt: null });
    expect(await jobsFor(repo.id)).toHaveLength(0);

    const a = await post(app, repo.id);
    expect(a.res.statusCode).toBe(202);
    expect(a.body.job_id).toBeTruthy();
    const b = await post(app, repo.id);
    expect(b.res.statusCode).toBe(202);
    expect(b.body.job_id).toBe(a.body.job_id);
    expect(await jobsFor(repo.id)).toHaveLength(1);
    expect((await get(app, repo.id)).state).toBe('generating');

    const done = await waitIdle(app, repo.id);
    expect(done.state).toBe('ready');
    expect(done.tour?.status).toBe('complete');
    expect(done.tour?.reasons).toEqual([]);
  });

  it('replace after two successes; a failing 3rd run keeps the tour and reports llm_failed; stale after sha change', async () => {
    const llm = new ScriptedLLM('openai');
    const intel = fakeIntel();
    const app = await makeApp({ llm, intel: intel.asIntel() });
    const repo = await makeRepo('onb-replace');

    await post(app, repo.id);
    const first = await waitIdle(app, repo.id);
    expect(JSON.stringify(first.tour)).toContain('First architecture text.');
    expect(first.stale).toBe(false);

    llm.arch = 'Second architecture text.';
    await post(app, repo.id);
    const second = await waitIdle(app, repo.id);
    expect(JSON.stringify(second.tour)).toContain('Second architecture text.');
    expect(JSON.stringify(second.tour)).not.toContain('First architecture text.');
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id));
    expect(rows).toHaveLength(1);

    llm.fail = true;
    await post(app, repo.id);
    const third = await waitIdle(app, repo.id);
    expect(third.tour).toEqual(second.tour);
    expect(third.last_attempt).toMatchObject({ outcome: 'skeleton_kept_previous', reason: 'llm_failed' });

    intel.state = indexState({ lastIndexedSha: 'sha-2' });
    expect((await get(app, repo.id)).stale).toBe(true);
  });

  it('no API key → skeleton tour with llm_unconfigured', async () => {
    const app = await makeApp({ intel: fakeIntel().asIntel(), noKey: true });
    const repo = await makeRepo('onb-nokey');
    await post(app, repo.id);
    const s = await waitIdle(app, repo.id);
    expect(s.state).toBe('ready');
    expect(s.tour?.status).toBe('skeleton');
    expect(s.tour?.reasons).toContain('llm_unconfigured');
    expect(s.last_attempt).toBeNull();
  });

  it('orphaned running row older than stuckMs is not in-flight; a new POST creates a new job', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp({ llm, intel: fakeIntel().asIntel() });
    const repo = await makeRepo('onb-orphan');
    const old = new Date(Date.now() - 60 * 60_000);
    const [orphan] = await pg.handle.db
      .insert(t.jobs)
      .values({
        workspaceId,
        kind: 'onboarding.generate',
        payload: { workspaceId, repoId: repo.id },
        status: 'running',
        scheduledAt: old,
        startedAt: old,
      })
      .returning();

    const s = await get(app, repo.id);
    expect(s.state).not.toBe('generating');
    expect(s.job).toBeNull();
    expect(s.last_attempt).toMatchObject({ outcome: 'failed' });

    const p = await post(app, repo.id);
    expect(p.res.statusCode).toBe(202);
    expect(p.body.job_id).not.toBe(orphan!.id);
    const after = await waitIdle(app, repo.id);
    expect(after.state).toBe('ready');
  });

  it('queued job older than stuckMs but alive in this process stays in-flight (no second job)', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp({ llm, intel: fakeIntel().asIntel() });
    const repo = await makeRepo('onb-live-queued');

    // Fill the JobRunner (concurrency 3) so the onboarding job stays queued.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    app.container.jobs.register('test.block', async () => gate);
    for (let i = 0; i < 3; i++) await app.container.jobs.enqueue(workspaceId, 'test.block', {});

    const a = await post(app, repo.id);
    expect(a.body.status).toBe('queued');
    await pg.handle.db
      .update(t.jobs)
      .set({ scheduledAt: new Date(Date.now() - 60 * 60_000) })
      .where(eq(t.jobs.id, a.body.job_id));

    const s = await get(app, repo.id);
    expect(s.state).toBe('generating');
    expect(s.job).toMatchObject({ id: a.body.job_id, status: 'queued' });
    const b = await post(app, repo.id);
    expect(b.body.job_id).toBe(a.body.job_id);
    expect(await jobsFor(repo.id)).toHaveLength(1);

    release();
    const done = await waitIdle(app, repo.id);
    expect(done.state).toBe('ready');
  });

  it('foreign / unknown repo → identical 404 and zero facade calls', async () => {
    const intel = fakeIntel();
    const app = await makeApp({ llm: new ScriptedLLM('openai'), intel: intel.asIntel() });
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const foreign = await makeRepo('onb-foreign', other!.id);

    const unknown = randomUUID();
    const bodies: unknown[] = [];
    for (const id of [foreign.id, unknown]) {
      const g = await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` });
      const p = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
      expect(g.statusCode).toBe(404);
      expect(p.statusCode).toBe(404);
      bodies.push(g.json(), p.json());
    }
    expect(bodies[0]).toEqual(bodies[2]);
    expect(bodies[1]).toEqual(bodies[3]);
    expect(intel.calls()).toBe(0);
    expect(await jobsFor(foreign.id)).toHaveLength(0);
  });

  it('per-index-state reasons', async () => {
    const cases: Array<{ name: string; state: IndexState; facts?: RepoFacts; env?: Record<string, string>; reasons: string[] }> = [
      { name: 'full', state: indexState(), reasons: [] },
      { name: 'partial', state: indexState({ status: 'partial' }), reasons: ['index_partial'] },
      { name: 'degraded', state: indexState({ status: 'degraded', degraded: true, degradedReason: 'index_partial' }), reasons: ['index_partial'] },
      { name: 'failed', state: indexState({ status: 'failed' }), reasons: ['index_failed'] },
      { name: 'missing', state: synthState(), reasons: ['index_missing'] },
      { name: 'disabled', state: indexState(), env: { REPO_INTEL_ENABLED: 'false' }, reasons: ['index_disabled'] },
      { name: 'noclone', state: indexState(), facts: emptyFacts({ hasClone: false }), reasons: ['no_clone'] },
    ];
    for (const c of cases) {
      const app = await makeApp({
        llm: new ScriptedLLM('openai'),
        intel: fakeIntel({ state: c.state, facts: c.facts }).asIntel(),
        env: c.env,
      });
      const repo = await makeRepo(`onb-reason-${c.name}`);
      await post(app, repo.id);
      const s = await waitIdle(app, repo.id);
      expect(s.tour?.reasons, c.name).toEqual(c.reasons);
    }
  });

  it('AC-50: no secret values in logs, persisted JSON or the prompt (real facade, seeded .env.example)', async () => {
    const llm = new ScriptedLLM('openai');
    const app = await makeApp({ llm });
    const spies = (['info', 'warn', 'error'] as const).map((l) => vi.spyOn(app.log, l));
    const repo = await makeRepo('onb-secrets');

    await post(app, repo.id);
    const s = await waitIdle(app, repo.id);
    expect(s.state).toBe('ready');

    const logged = JSON.stringify(spies.flatMap((sp) => sp.mock.calls));
    const [row] = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id));
    const jobs = JSON.stringify(await jobsFor(repo.id));
    const prompt = JSON.stringify(llm.calls.map((c) => (c.req as StructuredRequest<unknown>).messages));
    for (const secret of [ENV_SECRET, API_KEY]) {
      expect(logged).not.toContain(secret);
      expect(JSON.stringify(row!.json)).not.toContain(secret);
      expect(jobs).not.toContain(secret);
      expect(prompt).not.toContain(secret);
    }
    // Variable names are allowed; the value is not.
    expect(prompt).toContain('DATABASE_URL');
    spies.forEach((sp) => sp.mockRestore());
  });
});
