import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigError } from '../src/platform/errors.js';

type Job = { id: string; status: string; payload: Record<string, unknown>; startedAt: Date | null; scheduledAt: Date; finishedAt: Date | null; error: string | null };
const store = vi.hoisted(() => ({ jobs: [] as Job[], briefs: new Map<string, unknown>(), commits: 0 }));

vi.mock('../src/modules/brief/repository.js', () => ({
  BriefRepository: class {
    async getBrief(_ws: string, id: string) {
      return store.briefs.has(id) ? { json: store.briefs.get(id) } : undefined;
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
    async commitResult(_ws: string, prId: string, jobId: string, rec: unknown) {
      store.commits++;
      store.briefs.set(prId, rec);
      store.jobs.find((x) => x.id === jobId)!.payload.outcome = 'replaced';
      return 'replaced';
    }
  },
}));
vi.mock('../src/modules/intent/service.js', () => ({ IntentService: class { async get() { return null; } } }));
vi.mock('../src/modules/blast/service.js', () => ({ BlastService: class { async build() { throw new Error('nope'); } } }));
vi.mock('../src/modules/project-context/service.js', () => ({
  ProjectContextService: class { async resolveForRun() { return { specs: [], meta: [], skipped: [] }; } },
}));
vi.mock('../src/modules/settings/feature-models.js', () => ({
  resolveFeatureModel: async () => ({ provider: 'openai', model: 'test-model' }),
}));

const { BriefService } = await import('../src/modules/brief/service.js');
const { FAILURE_MESSAGES } = await import('../src/modules/brief/constants.js');

const WS = 'ws1';
const PR = 'pr1';
const PATCH = '@@ -1,1 +1,3 @@\n a\n+b\n+c\n';
const timing = { modelTimeoutMs: 50, jobTimeoutMs: 5_000, stuckMs: 1_000 };
const GOOD = {
  summary: 'Adds a thing.',
  risks: [{ kind: 'weird-kind', title: 'T', explanation: 'E', severity: 'high', file_refs: [{ file: 'src/a.ts', start_line: 2, end_line: 3 }] }],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'look here' }],
};

function setup(opts: { files?: unknown[]; llm?: () => Promise<unknown>; llmThrows?: Error; headSha?: string } = {}) {
  let n = 0;
  const handlers = new Map<string, (p: unknown, c: { jobId: string }) => Promise<void>>();
  const files = opts.files ?? [{ path: 'src/a.ts', additions: 2, deletions: 0, patch: PATCH }];
  const complete = vi.fn(opts.llm ?? (async (req: { schema: { parse(v: unknown): unknown } }) => ({ data: req.schema.parse(GOOD), model: 'm', tokensIn: 10, tokensOut: 5, costUsd: 0.1, raw: '', attempts: 1 })));
  const llmFactory = vi.fn(async () => {
    if (opts.llmThrows) throw opts.llmThrows;
    return { completeStructured: complete };
  });
  const enqueue = vi.fn(async (_ws: string, kind: string, payload: unknown) => {
    const id = `job${++n}`;
    store.jobs.push({ id, status: 'queued', payload: { ...(payload as object) }, startedAt: null, scheduledAt: new Date(Date.now() + n), finishedAt: null, error: null });
    const done = (async () => {
      await Promise.resolve();
      const j = store.jobs.find((x) => x.id === id)!;
      j.status = 'running';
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
  const pull = { id: PR, workspaceId: WS, repoId: 'r1', title: 'T', body: 'B', headSha: opts.headSha ?? 'sha-1' };
  const container = {
    db: {},
    jobs: { register: (k: string, h: never) => handlers.set(k, h), enqueue },
    tokenizer: { count: (s: string) => Math.ceil(s.length / 4) },
    llm: llmFactory,
    agentsRepo: { listEnabled: async () => [], activeSkills: async () => [] },
    reviewRepo: {
      getPull: async (ws: string, id: string) => (ws === WS && id === PR ? pull : undefined),
      getPullSnapshot: async (ws: string, id: string) => (ws === WS && id === PR ? { pull, files } : undefined),
      getRepo: async () => ({ id: 'r1', clonePath: null }),
    },
  };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const svc = new BriefService(container as never, timing, log);
  svc.registerJobHandler();
  const settle = async (jobId: string) => {
    for (let i = 0; i < 100 && ['queued', 'running'].includes(store.jobs.find((j) => j.id === jobId)!.status); i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  return { svc, complete, llmFactory, enqueue, log, settle };
}

beforeEach(() => {
  store.jobs.length = 0;
  store.briefs.clear();
  store.commits = 0;
});

describe('BriefService', () => {
  it('POST twice → same job (AC-3); unknown PR → 404', async () => {
    const { svc, enqueue } = setup({ llm: () => new Promise(() => {}) });
    const a = await svc.start(WS, PR);
    const b = await svc.start(WS, PR);
    expect(b.job_id).toBe(a.job_id);
    expect(enqueue).toHaveBeenCalledTimes(1);
    await expect(svc.start(WS, 'nope')).rejects.toThrow(/not found/i);
    await expect(svc.getState('other', PR)).rejects.toThrow(/not found/i);
  });

  it('orphaned queued job older than stuckMs → job_failed attempt, new POST allowed', async () => {
    const { svc, enqueue } = setup({ llm: () => new Promise(() => {}) });
    store.jobs.push({ id: 'old', status: 'running', payload: { workspaceId: WS, prId: PR }, startedAt: null, scheduledAt: new Date(Date.now() - 10_000), finishedAt: null, error: null });
    const state = await svc.getState(WS, PR);
    expect(state.state).toBe('none');
    expect(state.last_attempt?.reason).toBe('job_failed');
    expect(state.last_attempt?.message).toBe(FAILURE_MESSAGES.job_failed);
    const a = await svc.start(WS, PR);
    expect(a.job_id).not.toBe('old');
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('success: writes a record with head_sha, one model call, one log line, ready state', async () => {
    const { svc, complete, log, settle } = setup();
    const { job_id } = await svc.start(WS, PR);
    await settle(job_id);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]![0]).toMatchObject({ maxRetries: 0, timeoutMs: 50, maxTokens: 8000 });
    const calls = log.info.mock.calls.filter((c) => c[1] === 'brief: model call');
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toMatchObject({ prId: PR, provider: 'openai', tokens_in: 10, outcome: 'ok' });
    const state = await svc.getState(WS, PR);
    expect(state.state).toBe('ready');
    expect(state.brief?.head_sha).toBe('sha-1');
    expect(state.brief?.risks[0]?.kind).toBe('other');
    expect(state.stale).toBe(false);
  });

  it('no files → no_files, 0 model calls', async () => {
    const { svc, complete, settle } = setup({ files: [] });
    const { job_id } = await svc.start(WS, PR);
    await settle(job_id);
    expect(complete).not.toHaveBeenCalled();
    expect((await svc.getState(WS, PR)).last_attempt).toMatchObject({ reason: 'no_files', message: FAILURE_MESSAGES.no_files });
  });

  it('missing key → llm_unconfigured, 0 model calls', async () => {
    const { svc, complete, settle } = setup({ llmThrows: new ConfigError('no key') });
    const { job_id } = await svc.start(WS, PR);
    await settle(job_id);
    expect(complete).not.toHaveBeenCalled();
    expect((await svc.getState(WS, PR)).last_attempt?.reason).toBe('llm_unconfigured');
  });

  it('provider error → llm_failed with the fixed message, never the provider text', async () => {
    const { svc, settle } = setup({ llm: async () => { throw new Error('SECRET upstream body'); } });
    const { job_id } = await svc.start(WS, PR);
    await settle(job_id);
    const state = await svc.getState(WS, PR);
    expect(state.last_attempt).toMatchObject({ reason: 'llm_failed', message: FAILURE_MESSAGES.llm_failed });
    expect(JSON.stringify([state, store.jobs])).not.toContain('SECRET');
    expect(state.brief).toBeNull();
  });

  it('schema-validation failure → llm_invalid', async () => {
    const { svc, settle } = setup({ llm: async () => { throw new Error('X structured output failed schema validation for Y'); } });
    const { job_id } = await svc.start(WS, PR);
    await settle(job_id);
    expect((await svc.getState(WS, PR)).last_attempt?.reason).toBe('llm_invalid');
  });

  it('job older than stuckMs when it starts → job_failed before any paid call', async () => {
    const { svc, complete } = setup();
    store.jobs.push({ id: 'j0', status: 'queued', payload: { workspaceId: WS, prId: PR }, startedAt: null, scheduledAt: new Date(Date.now() - 5_000), finishedAt: null, error: null });
    await expect(svc.run({ workspaceId: WS, prId: PR }, 'j0')).rejects.toThrow();
    expect(complete).not.toHaveBeenCalled();
  });

  it('older job that is no longer the latest → superseded, no model call', async () => {
    const { svc, complete } = setup();
    store.jobs.push(
      { id: 'a', status: 'running', payload: { workspaceId: WS, prId: PR }, startedAt: null, scheduledAt: new Date(Date.now() - 100), finishedAt: null, error: null },
      { id: 'b', status: 'queued', payload: { workspaceId: WS, prId: PR }, startedAt: null, scheduledAt: new Date(), finishedAt: null, error: null },
    );
    await svc.run({ workspaceId: WS, prId: PR }, 'a');
    expect(complete).not.toHaveBeenCalled();
    expect(store.jobs[0]!.payload.outcome).toBe('superseded');
  });

  it('stale when the PR head moved after the brief was written', async () => {
    const { svc, settle } = setup({ headSha: 'sha-1' });
    const { job_id } = await svc.start(WS, PR);
    await settle(job_id);
    const rec = store.briefs.get(PR) as { head_sha: string };
    store.briefs.set(PR, { ...rec, head_sha: 'older' });
    expect((await svc.getState(WS, PR)).stale).toBe(true);
  });
});
