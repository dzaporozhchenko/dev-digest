/**
 * Spec-derived DB-backed acceptance tests for the Onboarding Generator
 * (specs/2026-12-13-onboarding-generator.md). Self-skips without Docker.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { OnboardingTourState, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { emptyFacts, emptyGraph, indexState } from './helpers/onboarding-fixture.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const output = {
  architecture_md: 'Arch prose',
  critical_path_notes: [],
  how_to_run: { intro_md: null, step_notes: [] },
  reading_notes: [],
  first_tasks: [],
};

class GatedLLM extends MockLLMProvider {
  gate: Promise<void> | null = null;
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    if (this.gate) await this.gate;
    const data = (req.schema as { parse(v: unknown): T }).parse(output);
    return { data, model: req.model, tokensIn: 1, tokensOut: 1, costUsd: 0, raw: '', attempts: 1 };
  }
}

function fakeIntel(hasClone = true) {
  const f = {
    getIndexState: vi.fn(async () => indexState({ lastIndexedSha: 'sha-1' })),
    getRepoFacts: vi.fn(async () => emptyFacts({ hasClone })),
    getGraphFacts: vi.fn(async () => emptyGraph()),
    getEndpointFacts: vi.fn(async () => []),
  };
  return f as unknown as RepoIntel;
}

d('onboarding acceptance (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let clone: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;
    clone = await mkdtemp(join(tmpdir(), 'onb-acc-'));
    await writeFile(join(clone, 'README.md'), '# Demo\n');
  });
  afterAll(async () => {
    for (const a of apps) await a.close();
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  async function makeApp(llm: MockLLMProvider, git = new MockGitClient({}), hasClone = true) {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git,
        llm: { openrouter: llm },
        repoIntel: fakeIntel(hasClone),
        secrets: { get: async () => 'sk-test' },
      },
    });
    apps.push(app);
    return app;
  }
  async function makeRepo(name: string, clonePath: string | null = clone) {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath })
      .returning();
    return repo!;
  }
  const get = async (app: FastifyInstance, id: string) =>
    (await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).json() as OnboardingTourState;
  const post = (app: FastifyInstance, id: string) => app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
  async function idle(app: FastifyInstance, id: string) {
    const start = Date.now();
    for (;;) {
      const s = await get(app, id);
      if (s.state !== 'generating') return s;
      if (Date.now() - start > 15_000) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 40));
    }
  }
  const jobsOf = (repoId: string) =>
    pg.handle.db.select().from(t.jobs).where(sql`${t.jobs.payload}->>'repoId' = ${repoId}`);

  it('AC-1/AC-2: POST answers 202 < 500 ms with queued|running while the model is pending; concurrent POSTs -> one job, one model call', async () => {
    const llm = new GatedLLM('openai');
    let release!: () => void;
    llm.gate = new Promise((r) => (release = r));
    const app = await makeApp(llm);
    const repo = await makeRepo('acc-concurrent');

    const t0 = Date.now();
    const [a, b] = await Promise.all([post(app, repo.id), post(app, repo.id)]);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(a.statusCode).toBe(202);
    const A = a.json() as { job_id: string; status: string };
    expect(['queued', 'running']).toContain(A.status);
    expect((b.json() as { job_id: string }).job_id).toBe(A.job_id);

    await new Promise((r) => setTimeout(r, 100));
    release();
    const s = await idle(app, repo.id);
    expect(s.state).toBe('ready');
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(await jobsOf(repo.id)).toHaveLength(1);
  });

  it('AC-5: two successful generations leave exactly one tour row with the later generated_at', async () => {
    const app = await makeApp(new GatedLLM('openai'));
    const repo = await makeRepo('acc-replace');
    await post(app, repo.id);
    await idle(app, repo.id);
    const [r1] = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id));
    await new Promise((r) => setTimeout(r, 20));
    await post(app, repo.id);
    await idle(app, repo.id);
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repo.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.generatedAt.getTime()).toBeGreaterThan(r1!.generatedAt.getTime());
    const s = await get(app, repo.id);
    expect(new Date(s.tour!.generated_at).getTime()).toBeGreaterThan(r1!.generatedAt.getTime() - 1);
  });

  it('AC-4/AC-31: resync/index activity enqueues no onboarding job; generating for a no-clone repo enqueues no clone/index/resync job and never touches git', async () => {
    const git = new MockGitClient({});
    const app = await makeApp(new GatedLLM('openai'), git, false);
    const repo = await makeRepo('acc-noclone', null);

    await app.inject({ method: 'POST', url: `/repos/${repo.id}/resync` });
    await new Promise((r) => setTimeout(r, 200));
    expect((await jobsOf(repo.id)).filter((j) => j.kind === 'onboarding.generate')).toHaveLength(0);
    expect((await get(app, repo.id)).state).toBe('none');

    const before = (await jobsOf(repo.id)).length;
    const clonesBefore = git.cloned.length;
    const syncsBefore = git.syncs.length;
    await post(app, repo.id);
    const s = await idle(app, repo.id);
    expect(s.tour?.reasons).toContain('no_clone');
    const added = (await jobsOf(repo.id)).slice(before);
    expect(added.map((j) => j.kind)).toEqual(['onboarding.generate']);
    expect(git.cloned.length).toBe(clonesBefore);
    expect(git.syncs.length).toBe(syncsBefore);
  });

  it('AC-30: per-index-state reasons also apply when the model is unavailable (skeleton) and keep the index reason first', async () => {
    const intel = {
      getIndexState: async () => indexState({ status: 'partial' }),
      getRepoFacts: async () => emptyFacts(),
      getGraphFacts: async () => emptyGraph(),
      getEndpointFacts: async () => [],
    } as unknown as RepoIntel;
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({}), repoIntel: intel, secrets: { get: async () => undefined } },
    });
    apps.push(app);
    const repo = await makeRepo('acc-skel-partial');
    await post(app, repo.id);
    const s = await idle(app, repo.id);
    expect(s.tour?.status).toBe('skeleton');
    expect(s.tour?.reasons).toEqual(['index_partial', 'llm_unconfigured']);
  });
});
