import {
  PrBriefFailureReason,
  PrBriefRecord,
  type PrBriefGenerateAccepted,
  type PrBriefState,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { ConfigError, NotFoundError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';
import { BlastService } from '../blast/service.js';
import { IntentService } from '../intent/service.js';
import { mergeAttachments } from '../project-context/helpers.js';
import { ProjectContextService } from '../project-context/service.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { classifyFile } from '../smart-diff/classify.js';
import {
  FAILURE_MESSAGES,
  GENERATE_JOB_KIND,
  JOB_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS,
  MODEL_TIMEOUT_MS,
  SPEC_DOCS_MAX,
  SPEC_TOKENS_MAX,
  STUCK_MS,
} from './constants.js';
import { groundBrief } from './grounding.js';
import { newSideRanges } from './hunks.js';
import { assembleBriefInput, BriefBudgetError, type BriefFacts } from './input.js';
import { PrBriefModelOutput } from './model-output.js';
import { buildSystemPrompt } from './prompt.js';
import { BriefTooLargeError, buildRecord } from './record.js';
import { BriefRepository, type JobRow } from './repository.js';

/**
 * PR Brief generator.
 *
 *   start    → JobRunner job (one at a time per PR): facts → bounded input →
 *              ONE structured model call → grounding → atomic write
 *   getState → stored brief (validated), in-flight job, stale flag, last failed attempt
 */

interface GenerateJobPayload {
  workspaceId: string;
  prId: string;
}

/**
 * Thrown from the job handler for every failure. No HTTP status/network code, so
 * JobRunner's retry predicate treats it as final; its message is a fixed text
 * (stored in `jobs.error`), never provider/FS error text.
 */
export class BriefJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BriefJobError';
  }
}

/** Internal control flow: a failure with a reason code. */
class BriefFailure extends Error {
  constructor(public reason: PrBriefFailureReason) {
    super(reason);
  }
}

export interface BriefTiming {
  /** The single model call. */
  modelTimeoutMs: number;
  /** The whole job; a result arriving after it is discarded. */
  jobTimeoutMs: number;
  /** A queued/running job older than this (since scheduling) is orphaned. */
  stuckMs: number;
}

const DEFAULT_TIMING: BriefTiming = {
  modelTimeoutMs: MODEL_TIMEOUT_MS,
  jobTimeoutMs: JOB_TIMEOUT_MS,
  stuckMs: STUCK_MS,
};

export interface BriefLog {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}
const NOOP_LOG: BriefLog = { info() {}, warn() {}, error() {} };

export class BriefService {
  private repo: BriefRepository;
  private intent: IntentService;
  private blast: BlastService;
  private projectContext: ProjectContextService;
  /** Per-PR serialisation of `start` (single API process), so two POSTs cannot both enqueue. */
  private starting = new Map<string, Promise<unknown>>();

  constructor(
    private container: Container,
    private timing: BriefTiming = DEFAULT_TIMING,
    private log: BriefLog = NOOP_LOG,
  ) {
    this.repo = new BriefRepository(container.db);
    this.intent = new IntentService(container);
    this.blast = new BlastService(container);
    this.projectContext = new ProjectContextService(container);
  }

  registerJobHandler(): void {
    this.container.jobs.register(
      GENERATE_JOB_KIND,
      async (payload, { jobId }) => {
        try {
          await this.run(payload as GenerateJobPayload, jobId);
        } catch (err) {
          const { workspaceId } = payload as GenerateJobPayload;
          const reason = err instanceof BriefFailure ? err.reason : 'job_failed';
          if (!(err instanceof BriefFailure)) {
            this.log.error({ jobId, err: (err as Error).name }, 'brief: unexpected job failure');
          }
          await this.repo
            .recordAttempt(workspaceId, jobId, { outcome: 'failed', reason })
            .catch(() => {});
          throw new BriefJobError(FAILURE_MESSAGES[reason]);
        }
      },
      { timeoutMs: this.timing.jobTimeoutMs, retries: 0 },
    );
  }

  // ---- start ---------------------------------------------------------------

  async start(workspaceId: string, prId: string): Promise<PrBriefGenerateAccepted> {
    await this.loadPull(workspaceId, prId);
    const prev = this.starting.get(prId) ?? Promise.resolve();
    const result = prev.catch(() => {}).then(() => this.startLocked(workspaceId, prId));
    const tail = result.catch(() => {});
    this.starting.set(prId, tail);
    try {
      return await result;
    } finally {
      if (this.starting.get(prId) === tail) this.starting.delete(prId);
    }
  }

  private async startLocked(workspaceId: string, prId: string): Promise<PrBriefGenerateAccepted> {
    const inFlight = await this.inFlight(workspaceId, prId);
    if (inFlight) return { job_id: inFlight.id, status: inFlight.status as 'queued' | 'running' };
    const job = await this.container.jobs.enqueue(workspaceId, GENERATE_JOB_KIND, { workspaceId, prId });
    // The outcome lands in the jobs row; callers poll GET /pulls/:id/brief.
    job.done.catch(() => {});
    return { job_id: job.id, status: 'queued' };
  }

  private isActive(job: JobRow | undefined): job is JobRow {
    return !!job && (job.status === 'queued' || job.status === 'running');
  }

  /** Latest job when queued/running and younger than stuckMs (since scheduling); else null. */
  private async inFlight(workspaceId: string, prId: string): Promise<JobRow | null> {
    const job = await this.repo.latestJob(workspaceId, prId);
    return this.isActive(job) && Date.now() - job.scheduledAt.getTime() <= this.timing.stuckMs ? job : null;
  }

  // ---- run -----------------------------------------------------------------

  async run(payload: GenerateJobPayload, jobId: string): Promise<void> {
    const { workspaceId, prId } = payload;
    const deadline = Date.now() + this.timing.jobTimeoutMs;

    const job = await this.repo.latestJob(workspaceId, prId);
    if (job && job.id !== jobId) {
      await this.repo.recordAttempt(workspaceId, jobId, { outcome: 'superseded' });
      return;
    }
    const scheduledAt = (job?.scheduledAt ?? new Date()).getTime();
    const expired = () => Date.now() - scheduledAt > this.timing.stuckMs || Date.now() > deadline;
    if (expired()) throw new BriefFailure('job_failed');

    const snap = await this.container.reviewRepo.getPullSnapshot(workspaceId, prId);
    if (!snap) return; // PR gone
    if (snap.files.length === 0) throw new BriefFailure('no_files');
    const { pull } = snap;

    const facts = await this.collectFacts(workspaceId, snap);
    let assembled;
    try {
      assembled = assembleBriefInput(facts, await buildSystemPrompt(), this.container.tokenizer);
    } catch (err) {
      throw err instanceof BriefBudgetError ? new BriefFailure('job_failed') : err;
    }

    let choice;
    let llm;
    try {
      choice = await resolveFeatureModel(this.container, workspaceId, 'risk_brief');
      llm = await this.container.llm(choice.provider);
    } catch (err) {
      throw new BriefFailure(err instanceof ConfigError ? 'llm_unconfigured' : 'job_failed');
    }

    // Last check before the paid call.
    if (expired()) throw new BriefFailure('job_failed');

    const started = Date.now();
    let result;
    try {
      result = await withTimeout(
        llm.completeStructured({
          model: choice.model,
          schema: PrBriefModelOutput,
          schemaName: 'PrBriefModelOutput',
          messages: assembled.messages,
          maxTokens: MAX_OUTPUT_TOKENS,
          maxRetries: 0,
          timeoutMs: this.timing.modelTimeoutMs,
        }),
        this.timing.modelTimeoutMs,
      );
    } catch (err) {
      const reason = /failed schema validation/i.test(err instanceof Error ? err.message : '')
        ? 'llm_invalid'
        : 'llm_failed';
      this.logCall(prId, choice, null, Date.now() - started, assembled.inputTokens, reason);
      throw new BriefFailure(reason);
    }
    const latencyMs = Date.now() - started;
    this.logCall(prId, choice, result, latencyMs, assembled.inputTokens, 'ok');

    const grounded = groundBrief(result.data as PrBriefModelOutput, assembled.retained, facts.files);
    let record;
    try {
      record = buildRecord({
        prId,
        headSha: pull.headSha,
        generatedAt: new Date().toISOString(),
        grounded,
        usage: {
          provider: choice.provider,
          model: result.model || choice.model,
          tokens_in: result.tokensIn,
          tokens_out: result.tokensOut,
          cost_usd: result.costUsd,
          input_tokens_estimated: assembled.inputTokens,
          latency_ms: latencyMs,
        },
        provenance: assembled.provenance,
      });
    } catch (err) {
      throw err instanceof BriefTooLargeError ? new BriefFailure('job_failed') : err;
    }

    if (expired()) throw new BriefFailure('job_failed');
    const outcome = await this.repo.commitResult(workspaceId, prId, jobId, record);
    this.log.info({ jobId, prId, outcome }, 'brief: written');
  }

  private logCall(
    prId: string,
    choice: { provider: string; model: string },
    result: { tokensIn: number; tokensOut: number; costUsd: number | null } | null,
    latencyMs: number,
    inputTokens: number,
    outcome: string,
  ): void {
    this.log.info(
      {
        prId,
        provider: choice.provider,
        model: choice.model,
        tokens_in: result?.tokensIn ?? null,
        tokens_out: result?.tokensOut ?? null,
        cost_usd: result?.costUsd ?? null,
        latency_ms: latencyMs,
        input_tokens: inputTokens,
        outcome,
      },
      'brief: model call',
    );
  }

  private async collectFacts(
    workspaceId: string,
    snap: NonNullable<Awaited<ReturnType<Container['reviewRepo']['getPullSnapshot']>>>,
  ): Promise<BriefFacts> {
    const { pull, files } = snap;

    const intentRow = await this.intent.get(workspaceId, pull.id).catch(() => null);
    const intent = intentRow
      ? { intent: intentRow.intent, in_scope: intentRow.in_scope, out_of_scope: intentRow.out_of_scope, stale: intentRow.stale }
      : null;

    const blastRes = await this.blast.build(workspaceId, pull.id).catch(() => null);
    const blast =
      blastRes && !(blastRes.degraded && blastRes.changed_symbols.length === 0)
        ? {
            summary: blastRes.summary,
            callers: blastRes.downstream.flatMap((d) => d.callers.map((c) => ({ file: c.file, line: c.line }))),
            endpoints: blastRes.impacted_endpoints,
          }
        : null;

    const repo = await this.container.reviewRepo.getRepo(pull.repoId);
    const docs = await this.projectContext.resolveForRun(
      repo?.clonePath ?? null,
      await this.attachments(workspaceId),
      { info() {} },
      { maxTokens: SPEC_TOKENS_MAX, maxDocs: SPEC_DOCS_MAX },
    );
    const truncated = new Set(docs.meta.filter((m) => m.truncated).map((m) => m.path));

    return {
      title: pull.title,
      description: pull.body,
      files: files.map((f) => ({
        path: f.path,
        role: classifyFile(f.path),
        additions: f.additions,
        deletions: f.deletions,
        ranges: newSideRanges(f.patch),
      })),
      intent,
      blast,
      specs: docs.specs.map((s) => ({
        path: s.source,
        content: s.content,
        ...(truncated.has(s.source) ? { truncated: true } : {}),
      })),
      skippedSpecs: docs.skipped.map((s) => s.path),
    };
  }

  /** Enabled agents' attached docs (agent docs then skill docs), union in createdAt,id order. */
  private async attachments(workspaceId: string) {
    const agents = [...(await this.container.agentsRepo.listEnabled(workspaceId))].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const seen = new Set<string>();
    const out: ReturnType<typeof mergeAttachments> = [];
    for (const agent of agents) {
      const skills = await this.container.agentsRepo.activeSkills(agent.id);
      const merged = mergeAttachments(
        agent.contextDocs ?? [],
        skills.map((l) => ({ name: l.skill.name, contextDocs: l.skill.contextDocs ?? [] })),
      );
      for (const a of merged) {
        if (seen.has(a.path)) continue;
        seen.add(a.path);
        out.push(a);
      }
    }
    return out;
  }

  // ---- state ---------------------------------------------------------------

  async getState(workspaceId: string, prId: string): Promise<PrBriefState> {
    const pull = await this.loadPull(workspaceId, prId);
    const row = await this.repo.getBrief(workspaceId, prId);
    let brief: PrBriefRecord | null = null;
    if (row) {
      const parsed = PrBriefRecord.safeParse(row.json);
      if (parsed.success) brief = parsed.data;
      else this.log.warn({ prId }, 'brief: stored brief failed validation, ignoring it');
    }

    const latest = await this.repo.latestJob(workspaceId, prId);
    const inFlight = this.isActive(latest) && Date.now() - latest.scheduledAt.getTime() <= this.timing.stuckMs ? latest : null;
    const orphan = this.isActive(latest) && !inFlight ? latest : null;

    return {
      state: inFlight ? 'generating' : brief ? 'ready' : 'none',
      job: inFlight
        ? {
            id: inFlight.id,
            status: inFlight.status as 'queued' | 'running',
            started_at: inFlight.startedAt ? inFlight.startedAt.toISOString() : null,
          }
        : null,
      brief,
      stale: brief ? brief.head_sha !== pull.headSha : false,
      last_attempt: await this.lastAttempt(workspaceId, prId, orphan),
    };
  }

  private async lastAttempt(
    workspaceId: string,
    prId: string,
    orphan: JobRow | null,
  ): Promise<PrBriefState['last_attempt']> {
    if (orphan) {
      return { at: orphan.scheduledAt.toISOString(), reason: 'job_failed', message: FAILURE_MESSAGES.job_failed };
    }
    const job = await this.repo.latestFinishedJob(workspaceId, prId);
    if (!job) return null;
    const p = (job.payload ?? {}) as { outcome?: string; reason?: string };
    if (job.status !== 'failed' && p.outcome !== 'failed') return null;
    const parsed = PrBriefFailureReason.safeParse(p.reason);
    const reason = parsed.success ? parsed.data : 'job_failed';
    const at = (job.finishedAt ?? job.startedAt ?? job.scheduledAt).toISOString();
    return { at, reason, message: FAILURE_MESSAGES[reason] };
  }

  private async loadPull(workspaceId: string, prId: string) {
    const pull = await this.container.reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }
}
