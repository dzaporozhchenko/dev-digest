import {
  OnboardingReason,
  OnboardingTour,
  type OnboardingGenerateAccepted,
  type OnboardingTourState,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { ConfigError, NotFoundError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';
import { defaultFeatureModel, getFeatureModelOverride } from '../settings/feature-models.js';
import {
  MODULE_GRAPH_MAX_EDGES,
  MODULE_GRAPH_MAX_NODES,
} from '../repo-intel/facts/constants.js';
import type { IndexState } from '../repo-intel/types.js';
import {
  GENERATE_JOB_KIND,
  JOB_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS,
  MODEL_TIMEOUT_MS,
  RANK_POOL,
} from './constants.js';
import { summarize, type TourInputs } from './derive.js';
import { classifyLlmError } from './helpers.js';
import { mergeModelOutput } from './merge.js';
import { OnboardingModelOutput } from './model-output.js';
import { buildFactsBlock, buildSystemPrompt, buildUserPrompt } from './prompt.js';
import { OnboardingRepository, type JobRow } from './repository.js';
import { buildSkeleton, TourTooLargeError, type TourContext, type TourUsage } from './skeleton.js';

/**
 * Onboarding Tour generator.
 *
 *   start    → JobRunner job (one at a time per repo): facts (code) → skeleton →
 *              ONE structured model call → merge (code) → replace the stored tour
 *   getState → stored tour (validated), in-flight job, stale flag, last failed attempt
 *
 * A failed or skeleton-only run never replaces a good (complete/degraded) tour.
 */

interface GenerateJobPayload {
  workspaceId: string;
  repoId: string;
}

/**
 * Thrown from the job handler for every failure. It carries no HTTP status or
 * network code, so JobRunner's retry predicate treats it as final. Its message
 * is stored in `jobs.error` and shown to the user, so it never wraps raw
 * provider/FS error text.
 */
export class OnboardingJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OnboardingJobError';
  }
}

export interface OnboardingTiming {
  /** The single model call. */
  modelTimeoutMs: number;
  /** The whole job; a result arriving after it is discarded. */
  jobTimeoutMs: number;
  /** A job not alive in this process and older than this is orphaned (restart). */
  stuckMs: number;
}

const DEFAULT_TIMING: OnboardingTiming = {
  modelTimeoutMs: MODEL_TIMEOUT_MS,
  jobTimeoutMs: JOB_TIMEOUT_MS,
  // AC-8: a non-live row older than the 150 s job limit is orphaned (live jobs are
  // protected by the in-process `live` map, so no extra grace is needed).
  stuckMs: JOB_TIMEOUT_MS,
};

export interface OnboardingLog {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

const NOOP_LOG: OnboardingLog = { info() {}, warn() {}, error() {} };

const INTERRUPTED_MESSAGE = 'Generation was interrupted before it finished. Regenerate to try again.';

export class OnboardingService {
  private repo: OnboardingRepository;
  /** repoId → id of the job this process is running (or has queued). */
  private live = new Map<string, string>();
  /** Per-repo serialisation of `start`, so two POSTs cannot both enqueue. */
  private starting = new Map<string, Promise<unknown>>();

  constructor(
    private container: Container,
    private timing: OnboardingTiming = DEFAULT_TIMING,
    private log: OnboardingLog = NOOP_LOG,
  ) {
    this.repo = new OnboardingRepository(container.db);
  }

  registerJobHandler(): void {
    this.container.jobs.register(
      GENERATE_JOB_KIND,
      async (payload, { jobId }) => {
        try {
          await this.run(payload as GenerateJobPayload, jobId);
        } catch (err) {
          if (err instanceof OnboardingJobError) throw err;
          this.log.error({ jobId, err: (err as Error).name }, 'onboarding: unexpected job failure');
          throw new OnboardingJobError('Tour generation failed unexpectedly.');
        }
      },
      { timeoutMs: this.timing.jobTimeoutMs, retries: 0 },
    );
  }

  // ---- start ---------------------------------------------------------------

  async start(workspaceId: string, repoId: string): Promise<OnboardingGenerateAccepted> {
    await this.loadRepo(workspaceId, repoId);
    const prev = this.starting.get(repoId) ?? Promise.resolve();
    const result = prev.catch(() => {}).then(() => this.startLocked(workspaceId, repoId));
    const tail = result.catch(() => {});
    this.starting.set(repoId, tail);
    try {
      return await result;
    } finally {
      if (this.starting.get(repoId) === tail) this.starting.delete(repoId);
    }
  }

  private async startLocked(workspaceId: string, repoId: string): Promise<OnboardingGenerateAccepted> {
    const inFlight = await this.inFlight(workspaceId, repoId);
    if (inFlight) return { job_id: inFlight.id, status: inFlight.status as 'queued' | 'running' };
    const payload: GenerateJobPayload = { workspaceId, repoId };
    const job = await this.container.jobs.enqueue(workspaceId, GENERATE_JOB_KIND, payload);
    this.live.set(repoId, job.id);
    // The outcome lands in the jobs row; callers poll GET /repos/:id/onboarding.
    job.done
      .catch(() => {})
      .finally(() => {
        if (this.live.get(repoId) === job.id) this.live.delete(repoId);
      });
    return { job_id: job.id, status: 'queued' };
  }

  /** Latest job when it is queued/running and not orphaned; otherwise null. */
  private async inFlight(workspaceId: string, repoId: string): Promise<JobRow | null> {
    const job = await this.repo.latestJob(workspaceId, repoId);
    if (!job || (job.status !== 'queued' && job.status !== 'running')) return null;
    return this.isOrphaned(job, repoId) ? null : job;
  }

  private isOrphaned(job: JobRow, repoId: string): boolean {
    if (this.live.get(repoId) === job.id) return false;
    // Not alive in this process: a young `running` row may belong to another
    // process; anything else older than stuckMs died with a restart.
    const base = job.status === 'running' ? (job.startedAt ?? job.scheduledAt) : job.scheduledAt;
    if (job.status === 'running' && Date.now() - base.getTime() <= this.timing.stuckMs) return false;
    return true;
  }

  // ---- run -----------------------------------------------------------------

  async run(payload: GenerateJobPayload, jobId: string): Promise<void> {
    const { workspaceId, repoId } = payload;
    const deadline = Date.now() + this.timing.jobTimeoutMs;

    if (!(await this.isLatest(workspaceId, repoId, jobId))) {
      await this.repo.recordAttempt(workspaceId, jobId, { outcome: 'superseded' });
      return;
    }
    const repo = await this.container.reviewRepo.getRepo(repoId);
    if (!repo || repo.workspaceId !== workspaceId) {
      this.log.info({ jobId }, 'onboarding: repo gone, nothing to do');
      return;
    }

    const state = await this.safeIndexState(repoId);
    const [facts, endpoints] = await Promise.all([
      this.container.repoIntel.getRepoFacts(repoId),
      this.container.repoIntel.getEndpointFacts(repoId),
    ]);
    const graph = await this.container.repoIntel.getGraphFacts(repoId, {
      rankLimit: RANK_POOL,
      packageRoots: facts.packageRoots,
      maxNodes: MODULE_GRAPH_MAX_NODES,
      maxEdges: MODULE_GRAPH_MAX_EDGES,
    });
    const inputs: TourInputs = {
      repo: { fullName: repo.fullName, defaultBranch: repo.defaultBranch },
      state,
      flagOn: this.container.config.repoIntelEnabled,
      facts,
      graph,
      endpoints,
    };
    const derived = summarize(inputs);
    const block = buildFactsBlock(inputs, derived);
    const ctx: TourContext = {
      repoId,
      now: new Date(),
      state,
      hasClone: facts.hasClone,
      factsBlockTruncated: block.truncated,
      usage: null,
    };

    const call = await this.callModel(workspaceId, block.text);
    let tour;
    if (call.ok) {
      try {
        tour = mergeModelOutput(derived, call.data, { ...ctx, usage: call.usage });
      } catch (err) {
        if (!(err instanceof TourTooLargeError)) throw err;
        tour = this.skeleton(() => buildSkeleton(derived, 'llm_invalid', ctx));
      }
    } else {
      tour = this.skeleton(() => buildSkeleton(derived, call.reason, ctx));
    }

    if (Date.now() > deadline) {
      throw new OnboardingJobError(
        'The run passed its time limit before it finished; the late result was discarded.',
      );
    }
    if (!(await this.isLatest(workspaceId, repoId, jobId))) {
      await this.repo.recordAttempt(workspaceId, jobId, { outcome: 'superseded' });
      return;
    }

    if (tour.status === 'skeleton' && (await this.hasGoodTour(workspaceId, repoId))) {
      await this.repo.recordAttempt(workspaceId, jobId, { outcome: 'skeleton_kept_previous', reasons: tour.reasons });
      this.log.info({ jobId, status: tour.status, reasons: tour.reasons }, 'onboarding: kept previous tour');
      return;
    }
    const written = await this.repo.upsertTour(workspaceId, repoId, tour, ctx.now);
    if (!written) {
      this.log.info({ jobId }, 'onboarding: repo gone before write, discarded');
      return;
    }
    await this.repo.recordAttempt(workspaceId, jobId, { outcome: 'replaced', reasons: tour.reasons });
    this.log.info({ jobId, status: tour.status, reasons: tour.reasons }, 'onboarding: tour written');
  }

  /** The skeleton itself too large → fail the job (the last good tour stays). */
  private skeleton<T>(build: () => T): T {
    try {
      return build();
    } catch (err) {
      if (err instanceof TourTooLargeError) {
        this.log.error({ err: err.name }, 'onboarding: skeleton exceeds the size limit');
        throw new OnboardingJobError('The generated tour is too large to store.');
      }
      throw err;
    }
  }

  private async callModel(
    workspaceId: string,
    factsBlock: string,
  ): Promise<
    | { ok: true; data: OnboardingModelOutput; usage: TourUsage }
    | { ok: false; reason: Extract<OnboardingReason, `llm_${string}`> }
  > {
    const choice =
      (await getFeatureModelOverride(this.container, workspaceId, 'onboarding')) ??
      defaultFeatureModel('onboarding');
    let llm;
    try {
      llm = await this.container.llm(choice.provider);
    } catch (err) {
      return { ok: false, reason: err instanceof ConfigError ? 'llm_unconfigured' : 'llm_failed' };
    }
    try {
      const result = await withTimeout(
        llm.completeStructured({
          model: choice.model,
          schema: OnboardingModelOutput,
          schemaName: 'OnboardingModelOutput',
          messages: [
            { role: 'system', content: await buildSystemPrompt() },
            { role: 'user', content: buildUserPrompt(factsBlock) },
          ],
          maxTokens: MAX_OUTPUT_TOKENS,
          maxRetries: 0,
          timeoutMs: this.timing.modelTimeoutMs,
        }),
        this.timing.modelTimeoutMs,
      );
      return {
        ok: true,
        data: result.data,
        usage: {
          provider: choice.provider,
          model: result.model || choice.model,
          tokens_in: result.tokensIn,
          tokens_out: result.tokensOut,
          cost_usd: result.costUsd,
        },
      };
    } catch (err) {
      return { ok: false, reason: classifyLlmError(err) };
    }
  }

  private async isLatest(workspaceId: string, repoId: string, jobId: string): Promise<boolean> {
    const latest = await this.repo.latestJob(workspaceId, repoId);
    return !latest || latest.id === jobId;
  }

  /** D2: a stored tour counts as good when it parses and is complete/degraded. */
  private async hasGoodTour(workspaceId: string, repoId: string): Promise<boolean> {
    const row = await this.repo.getTour(workspaceId, repoId);
    if (!row) return false;
    const parsed = OnboardingTour.safeParse(row.json);
    return parsed.success && (parsed.data.status === 'complete' || parsed.data.status === 'degraded');
  }

  private async safeIndexState(repoId: string): Promise<IndexState | null> {
    try {
      return await this.container.repoIntel.getIndexState(repoId);
    } catch {
      return null;
    }
  }

  // ---- state ---------------------------------------------------------------

  async getState(workspaceId: string, repoId: string): Promise<OnboardingTourState> {
    await this.loadRepo(workspaceId, repoId);
    const row = await this.repo.getTour(workspaceId, repoId);
    let tour: OnboardingTour | null = null;
    if (row) {
      const parsed = OnboardingTour.safeParse(row.json);
      if (parsed.success) tour = parsed.data;
      else this.log.warn({ repoId }, 'onboarding: stored tour failed validation, ignoring it');
    }

    const latest = await this.repo.latestJob(workspaceId, repoId);
    const inFlight = latest && (await this.inFlight(workspaceId, repoId));
    const orphan =
      latest && !inFlight && (latest.status === 'queued' || latest.status === 'running') ? latest : null;

    return {
      state: inFlight ? 'generating' : tour ? 'ready' : 'none',
      job: inFlight
        ? {
            id: inFlight.id,
            status: inFlight.status as 'queued' | 'running',
            started_at: inFlight.startedAt ? inFlight.startedAt.toISOString() : null,
          }
        : null,
      tour,
      stale: tour ? await this.isStale(repoId, tour) : false,
      last_attempt: await this.lastAttempt(workspaceId, repoId, orphan),
    };
  }

  /** D20: the current index sha / indexer version differ from what the tour recorded. */
  private async isStale(repoId: string, tour: OnboardingTour): Promise<boolean> {
    const state = await this.safeIndexState(repoId);
    if (!state) return false;
    const synth = state.degradedReason === 'no_data';
    const sha = state.lastIndexedSha ? state.lastIndexedSha : null;
    const version = synth ? null : state.indexerVersion;
    return sha !== tour.built_from.commit_sha || version !== tour.built_from.indexer_version;
  }

  private async lastAttempt(
    workspaceId: string,
    repoId: string,
    orphan: JobRow | null,
  ): Promise<OnboardingTourState['last_attempt']> {
    if (orphan) {
      return {
        at: (orphan.startedAt ?? orphan.scheduledAt).toISOString(),
        outcome: 'failed',
        reason: null,
        message: INTERRUPTED_MESSAGE,
      };
    }
    const job = await this.repo.latestFinishedJob(workspaceId, repoId);
    if (!job) return null;
    const at = (job.finishedAt ?? job.startedAt ?? job.scheduledAt).toISOString();
    if (job.status === 'failed') {
      return { at, outcome: 'failed', reason: null, message: job.error ?? 'Tour generation failed.' };
    }
    const p = (job.payload ?? {}) as { outcome?: string; reasons?: unknown };
    if (p.outcome !== 'skeleton_kept_previous') return null;
    const reasons = Array.isArray(p.reasons) ? p.reasons.filter((r): r is string => typeof r === 'string') : [];
    const parsed = reasons
      .map((r) => parseReason(r))
      .filter((r): r is OnboardingReason => r !== null);
    const reason = parsed.find((r) => r.startsWith('llm_')) ?? parsed[0] ?? null;
    return { at, outcome: 'skeleton_kept_previous', reason, message: null };
  }

  private async loadRepo(workspaceId: string, repoId: string) {
    const repo = await this.container.reviewRepo.getRepo(repoId);
    if (!repo || repo.workspaceId !== workspaceId) throw new NotFoundError('Repo not found');
    return repo;
  }
}

function parseReason(v: string): OnboardingReason | null {
  const r = OnboardingReason.safeParse(v);
  return r.success ? r.data : null;
}
