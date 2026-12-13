/**
 * Spec-derived acceptance tests for the Onboarding Generator
 * (specs/2026-12-13-onboarding-generator.md). Test names carry the AC id.
 * Derived from the AC text + "observable" lines, not from the implementation.
 * Fills gaps left by onboarding-*.test.ts / repo-intel-facts-*.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OnboardingTour } from '@devdigest/shared';
import { ConfigError } from '../src/platform/errors.js';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { buildModuleGraph } from '../src/modules/repo-intel/facts/module-graph.js';
import { stackFrom, parseManifest } from '../src/modules/repo-intel/facts/manifests.js';
import { summarize } from '../src/modules/onboarding/derive.js';
import { buildSystemPrompt } from '../src/modules/onboarding/prompt.js';
import { emptyFacts, emptyGraph, indexState, inputs, ranked } from './helpers/onboarding-fixture.js';

const store = vi.hoisted(() => ({
  tours: new Map<string, unknown>(),
  jobs: [] as Array<{ id: string; status: string; payload: Record<string, unknown>; startedAt: Date | null; scheduledAt: Date; finishedAt: Date | null; error: string | null }>,
}));

vi.mock('../src/modules/onboarding/repository.js', () => ({
  OnboardingRepository: class {
    async getTour(_ws: string, repoId: string) {
      return store.tours.has(repoId) ? { json: store.tours.get(repoId), generatedAt: new Date() } : undefined;
    }
    async upsertTour(_ws: string, repoId: string, json: unknown) {
      store.tours.set(repoId, json);
      return true;
    }
    async latestJob() {
      return [...store.jobs].sort((a, b) => b.scheduledAt.getTime() - a.scheduledAt.getTime())[0];
    }
    async latestFinishedJob() {
      return [...store.jobs].reverse().find((j) => (j.status === 'done' || j.status === 'failed') && j.payload.outcome !== 'superseded');
    }
    async recordAttempt(_ws: string, id: string, a: object) {
      const j = store.jobs.find((x) => x.id === id)!;
      j.payload = { ...j.payload, ...a };
    }
  },
}));

vi.mock('../src/modules/settings/feature-models.js', () => ({
  getFeatureModelOverride: async () => undefined,
  defaultFeatureModel: () => ({ provider: 'openai', model: 'test-model' }),
}));

const { OnboardingService } = await import('../src/modules/onboarding/service.js');

const WS = 'ws1';
const REPO = 'repo1';
const fast = { modelTimeoutMs: 2_000, jobTimeoutMs: 10_000, stuckMs: 5_000 };

const validOutput = (arch = 'Arch') => ({
  architecture_md: arch,
  critical_path_notes: [],
  how_to_run: { intro_md: null, step_notes: [] },
  reading_notes: [],
  first_tasks: [],
});
const okResult = (data: unknown) => ({ data, model: 'test-model', tokensIn: 10, tokensOut: 5, costUsd: 0.001, raw: '', attempts: 1 });

type Llm = { completeStructured: (req: unknown) => Promise<unknown> };
interface Opts {
  llm?: Llm | Error;
  facts?: ReturnType<typeof emptyFacts>;
  graph?: ReturnType<typeof emptyGraph>;
  endpoints?: Array<{ file: string; endpoint: string }>;
  state?: ReturnType<typeof indexState>;
  repoFactsError?: Error;
}

function fakeContainer(o: Opts = {}) {
  let n = 0;
  const facade = {
    state: o.state ?? indexState(),
    getIndexState: vi.fn(async () => facade.state),
    getRepoFacts: vi.fn(async () => {
      if (o.repoFactsError) throw o.repoFactsError;
      return o.facts ?? emptyFacts();
    }),
    getGraphFacts: vi.fn(async () => o.graph ?? emptyGraph()),
    getEndpointFacts: vi.fn(async () => o.endpoints ?? []),
  };
  const handlers = new Map<string, (p: unknown, c: { jobId: string }) => Promise<void>>();
  const enqueue = vi.fn(async (_ws: string, kind: string, payload: unknown) => {
    const id = `job${++n}`;
    store.jobs.push({ id, status: 'queued', payload: { ...(payload as object) }, startedAt: null, scheduledAt: new Date(Date.now() + n), finishedAt: null, error: null });
    const done = (async () => {
      await Promise.resolve();
      const j = store.jobs.find((x) => x.id === id)!;
      j.status = 'running';
      j.startedAt = new Date();
      try {
        await handlers.get(kind)!(payload, { jobId: id });
        j.status = 'done';
      } catch (e) {
        j.status = 'failed';
        j.error = (e as Error).message;
        throw e;
      } finally {
        j.finishedAt = new Date();
      }
    })();
    return { id, done };
  });
  const llmCalls: unknown[] = [];
  const container = {
    db: {},
    config: { repoIntelEnabled: true },
    repoIntel: facade,
    reviewRepo: {
      getRepo: vi.fn(async (id: string) => (id === REPO ? { id, workspaceId: WS, fullName: 'acme/api', defaultBranch: 'main' } : undefined)),
    },
    jobs: { register: (k: string, h: never) => handlers.set(k, h), enqueue },
    llm: vi.fn(async () => {
      if (o.llm instanceof Error) throw o.llm;
      const inner = o.llm ?? { completeStructured: async () => okResult(validOutput()) };
      return {
        completeStructured: (req: unknown) => {
          llmCalls.push(req);
          return inner.completeStructured(req);
        },
      };
    }),
  };
  return { container, facade, enqueue, llmCalls };
}

const mk = (c: ReturnType<typeof fakeContainer>, timing: Partial<typeof fast> | 'prod' = {}) => {
  const svc = new OnboardingService(c.container as never, timing === 'prod' ? undefined : { ...fast, ...timing });
  svc.registerJobHandler();
  return svc;
};
const settle = async (svc: InstanceType<typeof OnboardingService>) => {
  for (let i = 0; i < 200; i++) {
    const s = await svc.getState(WS, REPO);
    if (s.state !== 'generating') return s;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('still generating');
};
const generate = async (c: ReturnType<typeof fakeContainer>) => {
  const svc = mk(c);
  await svc.start(WS, REPO);
  return { svc, state: await settle(svc) };
};

beforeEach(() => {
  store.tours.clear();
  store.jobs.length = 0;
});

describe('generation lifecycle (acceptance)', () => {
  it('AC-1: start answers within 500 ms with a job id and queued|running while the model call is still pending', async () => {
    const c = fakeContainer({ llm: { completeStructured: () => new Promise(() => {}) } });
    const svc = mk(c, { modelTimeoutMs: 10_000, jobTimeoutMs: 20_000 });
    const t0 = Date.now();
    const res = await svc.start(WS, REPO);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(res.job_id).toBeTruthy();
    expect(['queued', 'running']).toContain(res.status);
    const s = await svc.getState(WS, REPO);
    expect(s.state).toBe('generating');
  });

  it('AC-2: concurrent starts share one job and the model is called exactly once', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const c = fakeContainer({ llm: { completeStructured: async () => (await gate, okResult(validOutput())) } });
    const svc = mk(c);
    const [a, b, d] = await Promise.all([svc.start(WS, REPO), svc.start(WS, REPO), svc.start(WS, REPO)]);
    expect(new Set([a.job_id, b.job_id, d.job_id]).size).toBe(1);
    expect(c.enqueue).toHaveBeenCalledTimes(1);
    release();
    const s = await settle(svc);
    expect(s.state).toBe('ready');
    expect(c.llmCalls).toHaveLength(1);
  });

  it('AC-8: unexpected failure during fact collection -> failed attempt with message, existing tour kept, new start accepted', async () => {
    const good = (await generate(fakeContainer({ llm: new ConfigError('x') }))).state.tour!;
    store.jobs.length = 0;
    store.tours.set(REPO, { ...good, status: 'complete' });
    const before = JSON.stringify(store.tours.get(REPO));

    const c = fakeContainer({ repoFactsError: new Error('db exploded: secret-conn-string') });
    const svc = mk(c);
    await svc.start(WS, REPO);
    const s = await settle(svc);
    expect(JSON.stringify(store.tours.get(REPO))).toBe(before);
    expect(s.state).toBe('ready');
    expect(s.last_attempt?.outcome).toBe('failed');
    expect(s.last_attempt?.message).toBeTruthy();
    expect(s.last_attempt?.message).not.toContain('secret-conn-string'); // no raw internals surfaced
    const again = await svc.start(WS, REPO);
    expect(again.job_id).not.toBe(store.jobs[0]!.id);
    expect(c.enqueue).toHaveBeenCalledTimes(2);
  });

  // D12/AC-8: "a generating state older than the 150 s job limit is treated as failed so the user can retry".
  // Was a defect (stuckMs had a +30 s grace); fixed: stuckMs = JOB_TIMEOUT_MS.
  it('AC-8: a running row older than the 150 s job limit (not alive in this process) lets a new start create a new job', async () => {
    const c = fakeContainer({ llm: new ConfigError('no key') });
    const svc = mk(c, 'prod'); // default timing => production limits
    const aged = new Date(Date.now() - 160_000);
    store.jobs.push({ id: 'stuck', status: 'running', payload: { workspaceId: WS, repoId: REPO }, startedAt: aged, scheduledAt: aged, finishedAt: null, error: null });
    const res = await svc.start(WS, REPO);
    expect(res.job_id).not.toBe('stuck');
    expect(c.enqueue).toHaveBeenCalledTimes(1);
  });

  it('D12: production budgets: 90 s model timeout, 2,500 output tokens, zero retries, one call', async () => {
    const c = fakeContainer();
    const svc = mk(c, 'prod');
    await svc.start(WS, REPO);
    await settle(svc);
    expect(c.llmCalls).toHaveLength(1);
    expect(c.llmCalls[0]).toMatchObject({ timeoutMs: 90_000, maxTokens: 2_500, maxRetries: 0 });
  });

  it('AC-31/AC-4: generation only reads facts; it enqueues nothing but its own job and never touches indexing', async () => {
    const c = fakeContainer({ facts: emptyFacts({ hasClone: false }) });
    const { state } = await generate(c);
    expect(state.tour?.built_from.has_clone).toBe(false);
    expect(state.tour?.reasons).toContain('no_clone');
    expect(c.enqueue.mock.calls.map((x) => x[1])).toEqual(['onboarding.generate']);
    expect(Object.keys(c.facade).filter((k) => /^(index|refresh|resync|clone)/i.test(k))).toEqual([]);
    // GET alone never enqueues (AC-4)
    store.tours.clear();
    store.jobs.length = 0;
    const idle = fakeContainer();
    const svc = mk(idle);
    expect((await svc.getState(WS, REPO)).state).toBe('none');
    expect(idle.enqueue).not.toHaveBeenCalled();
  });
});

describe('facts (acceptance)', () => {
  it('AC-10/AC-13: with no model, the persisted tour has populated facts_summary; 120 routes -> 40 listed, total 120, truncated', async () => {
    const endpoints = Array.from({ length: 120 }, (_, i) => ({ file: 'src/server.ts', endpoint: `GET /r${i}` }));
    const manifests = [
      { path: 'package.json', ecosystem: 'node' as const, name: 'x', description: null, deps: ['next'], scripts: { dev: 'next dev', test: 'vitest' } },
    ];
    const c = fakeContainer({
      llm: new ConfigError('no key'),
      endpoints,
      graph: emptyGraph({ ranked: [ranked('src/server.ts', 1, 2)] }),
      facts: emptyFacts({
        manifests,
        structure: [{ path: 'src', files: 5 }],
        keyFiles: ['README.md', 'package.json'],
        lockfiles: ['pnpm-lock.yaml'],
      }),
    });
    const { state } = await generate(c);
    const fs = state.tour!.facts_summary;
    expect(c.llmCalls).toHaveLength(0);
    expect(fs.stack).toContain('Node.js');
    expect(fs.structure).toEqual([{ dir: 'src', files: 5 }]);
    expect(fs.key_files).toEqual(['README.md', 'package.json']);
    expect(fs.scripts_total).toBe(2);
    expect(fs.routes_total).toBe(120);
    expect(fs.routes_listed).toBe(40);
    expect(fs.truncated).toBe(true);
  });

  it('AC-12: test/config/declaration/migration/fixture files with top rank never reach reading path or critical paths (via the real facade)', async () => {
    const junk = ['src/foo.test.ts', 'vitest.config.ts', 'src/types.d.ts', 'migrations/0001_init.sql', 'test/fixtures/data.ts', 'test/helper.ts'];
    const rows = [
      ...junk.map((p, i) => ({ path: p, pagerank: 10 - i, hotness: 0, rank: 10 - i })),
      { path: 'src/a.ts', pagerank: 1, hotness: 0, rank: 1 },
      { path: 'src/b.ts', pagerank: 0.5, hotness: 0, rank: 0.5 },
    ];
    const edges = [
      { fromFile: 'src/foo.test.ts', toFile: 'src/a.ts' },
      { fromFile: 'src/a.ts', toFile: 'src/b.ts' },
      ...junk.map((p) => ({ fromFile: 'src/b.ts', toFile: p })),
    ];
    const svc = new RepoIntelService({ config: { repoIntelEnabled: true }, db: {} as never } as never);
    (svc as unknown as { repo: unknown }).repo = { getEdges: async () => edges, getRankRows: async () => rows };
    const graph = await svc.getGraphFacts('r', { rankLimit: 50, packageRoots: [], maxNodes: 12, maxEdges: 20 });
    const d = summarize(inputs({ graph }));
    const shown = [...d.reading.items.map((i) => i.path), ...d.critical.map((c) => c.path)];
    for (const p of junk) expect(shown).not.toContain(p);
    expect(d.reading.items.map((i) => i.path)).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('AC-13: scripts capped at 30 listed with total recorded and truncated', () => {
    const scripts = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`s${i}`, `cmd ${i}`]));
    const d = summarize(inputs({ facts: emptyFacts({ manifests: [{ path: 'package.json', ecosystem: 'node', name: null, description: null, deps: [], scripts }] }) }));
    expect(d.scripts.listed).toHaveLength(30);
    expect(d.scripts.total).toBe(45);
    expect(d.truncated).toBe(true);
  });

  it('AC-13: structure/reading/critical caps hold for huge inputs (<=8 reading, <=6 critical)', () => {
    const rows = Array.from({ length: 200 }, (_, i) => ranked(`src/f${String(i).padStart(3, '0')}.ts`, 1 - i / 1000, 0));
    const d = summarize(inputs({ graph: emptyGraph({ ranked: rows }) }));
    expect(d.reading.items.length).toBeLessThanOrEqual(8);
    expect(d.critical.length).toBeLessThanOrEqual(6);
    expect(d.truncated).toBe(true);
  });

  it('AC-18: the stack aggregates the union across manifests of different ecosystems', () => {
    const m = [
      parseManifest('package.json', JSON.stringify({ name: 'web', dependencies: { next: '1' } })),
      parseManifest('services/api/pyproject.toml', '[project]\nname = "api"\ndependencies = ["fastapi"]\n'),
      parseManifest('tools/go.mod', 'module example.com/t\n'),
    ].filter((x): x is NonNullable<typeof x> => x !== null);
    const stack = stackFrom(m);
    expect(stack).toEqual(expect.arrayContaining(['Node.js', 'Next.js', 'Python', 'Go']));
  });

  it('AC-19: diagram is identical across two generations with different LLM outputs; a cycle keeps both directions', async () => {
    const graph = emptyGraph({
      ranked: [ranked('a/x.ts', 2, 1), ranked('b/y.ts', 1, 1)],
      moduleGraph: buildModuleGraph(
        [
          { fromFile: 'a/x.ts', toFile: 'b/y.ts' },
          { fromFile: 'b/y.ts', toFile: 'a/x.ts' },
          { fromFile: 'a/x.ts', toFile: 'a/z.ts' },
        ],
        [
          { path: 'a/x.ts', rank: 2 },
          { path: 'b/y.ts', rank: 1 },
        ],
        [],
      ),
    });
    const run = async (arch: string) => {
      store.tours.clear();
      store.jobs.length = 0;
      const c = fakeContainer({ graph, llm: { completeStructured: async () => okResult(validOutput(arch)) } });
      const { state } = await generate(c);
      return state.tour!;
    };
    const t1 = await run('First prose');
    const t2 = await run('Totally different prose ## with <b>markup</b>');
    expect(t1.sections[0].body_md).not.toBe(t2.sections[0].body_md);
    expect(t1.sections[0].diagram).toEqual(t2.sections[0].diagram);
    const edges = t1.sections[0].diagram!.edges.map((e) => `${e.from}>${e.to}`).sort();
    expect(edges).toEqual(['a>b', 'b>a']);
    expect(t1.sections[0].diagram!.nodes.length).toBeLessThanOrEqual(12);
  });
});

describe('model call and persistence (acceptance)', () => {
  it('AC-23: malformed JSON from a real provider adapter -> llm_invalid skeleton, one HTTP call', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: '{ not json at all' } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }));
    const provider = new OpenAIProvider('k');
    (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };
    const c = fakeContainer({ llm: provider as unknown as Llm });
    const { state } = await generate(c);
    expect(state.tour?.status).toBe('skeleton');
    expect(state.tour?.reasons).toContain('llm_invalid');
    expect(state.tour?.reasons).not.toContain('llm_failed');
    expect(create).toHaveBeenCalledTimes(1); // AC-9: no retries
  });

  it('AC-23: schema-valid JSON of the wrong shape is also llm_invalid', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: JSON.stringify({ architecture_md: 5 }) } }], usage: {} }));
    const provider = new OpenAIProvider('k');
    (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };
    const { state } = await generate(fakeContainer({ llm: provider as unknown as Llm }));
    expect(state.tour?.reasons).toContain('llm_invalid');
  });

  it('AC-35: the persisted tour records generated_at, file count, sha, indexer version, index status and usage', async () => {
    const full = (await generate(fakeContainer({ state: indexState({ filesIndexed: 321, lastIndexedSha: 'deadbeef', indexerVersion: 7 }) }))).state.tour!;
    expect(OnboardingTour.safeParse(store.tours.get(REPO)).success).toBe(true);
    expect(Number.isNaN(Date.parse(full.generated_at))).toBe(false);
    expect(full.built_from).toEqual({ commit_sha: 'deadbeef', indexer_version: 7, index_status: 'full', files_indexed: 321, has_clone: true });
    expect(full.usage).toEqual({ provider: 'openai', model: 'test-model', tokens_in: 10, tokens_out: 5, cost_usd: 0.001 });
    store.tours.clear();
    store.jobs.length = 0;
    const skel = (await generate(fakeContainer({ llm: new ConfigError('no key') }))).state.tour!;
    expect(skel.usage).toBeNull();
    expect(skel.status).toBe('skeleton');
  });

  it('AC-35/AC-6: model succeeded but price unknown -> usage kept with cost_usd null', async () => {
    const c = fakeContainer({ llm: { completeStructured: async () => ({ ...okResult(validOutput()), costUsd: null }) } });
    const t = (await generate(c)).state.tour!;
    expect(t.usage).toMatchObject({ tokens_in: 10, tokens_out: 5, cost_usd: null });
  });

  it('AC-36: a changed indexer version alone makes the tour stale; unchanged does not', async () => {
    const c = fakeContainer({ state: indexState({ indexerVersion: 3, lastIndexedSha: 'abc123' }) });
    const { svc, state } = await generate(c);
    expect(state.stale).toBe(false);
    c.facade.state = indexState({ indexerVersion: 4, lastIndexedSha: 'abc123' });
    expect((await svc.getState(WS, REPO)).stale).toBe(true);
    c.facade.state = indexState({ indexerVersion: 3, lastIndexedSha: 'newsha' });
    expect((await svc.getState(WS, REPO)).stale).toBe(true);
    c.facade.state = indexState({ indexerVersion: 3, lastIndexedSha: 'abc123' });
    expect((await svc.getState(WS, REPO)).stale).toBe(false);
  });

  it('AC-36: stale is false when there is no tour', async () => {
    const svc = mk(fakeContainer());
    expect((await svc.getState(WS, REPO)).stale).toBe(false);
  });
});

describe('prompt (acceptance)', () => {
  it('AC-47/AC-28: system prompt tells the model repo content is data only, asks for English, asks for no diagrams, drops the old section set', async () => {
    const p = await buildSystemPrompt();
    expect(p).toMatch(/<untrusted>[\s\S]*DATA[\s\S]*never\s+instructions/i);
    expect(p).toContain('Write all text in English.');
    expect(p).not.toMatch(/routes_and_apis/);
    expect(p).not.toMatch(/mermaid/i);
    expect(p).toMatch(/Do not include any figures|no diagrams|never.*diagram/i);
  });
});
