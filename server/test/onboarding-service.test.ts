import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OnboardingTour } from '@devdigest/shared';
import { ConfigError } from '../src/platform/errors.js';
import { emptyFacts, emptyGraph, indexState } from './helpers/onboarding-fixture.js';

/** In-memory stand-in for the Drizzle repository (the SQL itself is covered by the it-test). */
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
const timing = { modelTimeoutMs: 50, jobTimeoutMs: 5_000, stuckMs: 1_000 };

function fakeContainer(llm: { completeStructured: (req: unknown) => Promise<unknown> } | Error) {
  let n = 0;
  const facade = {
    getIndexState: vi.fn(async () => indexState()),
    getRepoFacts: vi.fn(async () => emptyFacts()),
    getGraphFacts: vi.fn(async () => emptyGraph()),
    getEndpointFacts: vi.fn(async () => []),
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
  const container = {
    db: {},
    config: { repoIntelEnabled: true },
    repoIntel: facade,
    reviewRepo: {
      getRepo: vi.fn(async (id: string) => (id === REPO ? { id, workspaceId: WS, fullName: 'acme/api', defaultBranch: 'main' } : id === 'foreign' ? { id, workspaceId: 'other', fullName: 'x/y', defaultBranch: 'main' } : undefined)),
    },
    jobs: { register: (k: string, h: never) => handlers.set(k, h), enqueue },
    llm: vi.fn(async () => {
      if (llm instanceof Error) throw llm;
      return llm;
    }),
  };
  return { container, facade, enqueue };
}

const mk = (c: ReturnType<typeof fakeContainer>) => {
  const svc = new OnboardingService(c.container as never, timing);
  svc.registerJobHandler();
  return svc;
};
const settle = async (svc: InstanceType<typeof OnboardingService>) => {
  for (let i = 0; i < 100; i++) {
    const s = await svc.getState(WS, REPO);
    if (s.state !== 'generating') return s;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('still generating');
};

beforeEach(() => {
  store.tours.clear();
  store.jobs.length = 0;
});

describe('OnboardingService', () => {
  it('LLM 500 -> exactly one call, skeleton with llm_failed (AC-9)', async () => {
    const calls = vi.fn(async () => {
      throw Object.assign(new Error('boom'), { status: 500 });
    });
    const c = fakeContainer({ completeStructured: calls });
    const svc = mk(c);
    await svc.start(WS, REPO);
    const s = await settle(svc);
    expect(calls).toHaveBeenCalledTimes(1);
    const req = calls.mock.calls[0] as unknown as [{ maxRetries: number }];
    expect(req[0].maxRetries).toBe(0);
    expect(s.tour?.status).toBe('skeleton');
    expect(s.tour?.reasons).toContain('llm_failed');
  });

  it('ConfigError -> zero model calls, llm_unconfigured', async () => {
    const c = fakeContainer(new ConfigError('no key'));
    const svc = mk(c);
    await svc.start(WS, REPO);
    const s = await settle(svc);
    expect(s.tour?.reasons).toContain('llm_unconfigured');
  });

  it('hanging LLM is cut by modelTimeoutMs -> llm_failed', async () => {
    const c = fakeContainer({ completeStructured: () => new Promise(() => {}) });
    const svc = mk(c);
    await svc.start(WS, REPO);
    const s = await settle(svc);
    expect(s.tour?.reasons).toContain('llm_failed');
  });

  it('two parallel starts enqueue once', async () => {
    const c = fakeContainer({ completeStructured: () => new Promise(() => {}) });
    const svc = new OnboardingService(c.container as never, { ...timing, modelTimeoutMs: 10_000 });
    svc.registerJobHandler();
    const [a, b] = await Promise.all([svc.start(WS, REPO), svc.start(WS, REPO)]);
    expect(c.enqueue).toHaveBeenCalledTimes(1);
    expect(a.job_id).toBe(b.job_id);
  });

  it('corrupt stored json -> state none, no tour; D2 sees no good tour', async () => {
    store.tours.set(REPO, { nonsense: true });
    const warn = vi.fn();
    const c = fakeContainer(new ConfigError('no key'));
    const svc = new OnboardingService(c.container as never, timing, { info() {}, warn, error() {} });
    const s = await svc.getState(WS, REPO);
    expect(s.state).toBe('none');
    expect(s.tour).toBeNull();
    expect(warn).toHaveBeenCalled();
    // a skeleton run replaces the corrupt row instead of "keeping" it
    svc.registerJobHandler();
    await svc.start(WS, REPO);
    const after = await settle(svc);
    expect(OnboardingTour.safeParse(store.tours.get(REPO)).success).toBe(true);
    expect(after.last_attempt).toBeNull();
  });

  it('skeleton keeps a previous good tour and reports last_attempt', async () => {
    const good = (await (async () => {
      const c0 = fakeContainer(new ConfigError('x'));
      const s0 = mk(c0);
      await s0.start(WS, REPO);
      return (await settle(s0)).tour!;
    })());
    store.jobs.length = 0;
    store.tours.set(REPO, { ...good, status: 'complete' });
    const c = fakeContainer(new ConfigError('no key'));
    const svc = mk(c);
    await svc.start(WS, REPO);
    const s = await settle(svc);
    expect(s.tour?.status).toBe('complete');
    expect(s.last_attempt).toMatchObject({ outcome: 'skeleton_kept_previous', reason: 'llm_unconfigured' });
  });

  it('superseded handler writes nothing', async () => {
    const c = fakeContainer({ completeStructured: vi.fn() });
    const svc = mk(c);
    store.jobs.push({ id: 'old', status: 'running', payload: { workspaceId: WS, repoId: REPO }, startedAt: new Date(), scheduledAt: new Date(1), finishedAt: null, error: null });
    store.jobs.push({ id: 'newer', status: 'queued', payload: { workspaceId: WS, repoId: REPO }, startedAt: null, scheduledAt: new Date(2), finishedAt: null, error: null });
    await svc.run({ workspaceId: WS, repoId: REPO }, 'old');
    expect(store.tours.size).toBe(0);
    expect(store.jobs.find((j) => j.id === 'old')!.payload.outcome).toBe('superseded');
    expect(c.facade.getRepoFacts).not.toHaveBeenCalled();
  });

  it('orphaned running row (old, not live) is not in flight; a new start enqueues', async () => {
    const c = fakeContainer(new ConfigError('no key'));
    const svc = mk(c);
    store.jobs.push({ id: 'dead', status: 'running', payload: { workspaceId: WS, repoId: REPO }, startedAt: new Date(Date.now() - 60_000), scheduledAt: new Date(Date.now() - 60_000), finishedAt: null, error: null });
    const before = await svc.getState(WS, REPO);
    expect(before.state).toBe('none');
    expect(before.last_attempt?.outcome).toBe('failed');
    await svc.start(WS, REPO);
    expect(c.enqueue).toHaveBeenCalledTimes(1);
  });

  it('foreign / unknown repo -> NotFound, facade untouched', async () => {
    const c = fakeContainer(new ConfigError('x'));
    const svc = mk(c);
    await expect(svc.getState(WS, 'foreign')).rejects.toThrow('Repo not found');
    await expect(svc.start(WS, 'foreign')).rejects.toThrow('Repo not found');
    await expect(svc.getState(WS, 'nope')).rejects.toThrow('Repo not found');
    for (const fn of Object.values(c.facade)) expect(fn).not.toHaveBeenCalled();
    expect(c.enqueue).not.toHaveBeenCalled();
  });
});
