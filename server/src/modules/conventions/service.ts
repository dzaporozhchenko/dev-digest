import {
  ConventionExtraction,
  type Convention,
  type ConventionExtractAccepted,
  type ConventionList,
  type ConventionPatch,
  type ConventionSkillRequest,
  type SkillDetail,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { defaultFeatureModel, getFeatureModelOverride } from '../settings/feature-models.js';
import { isUniqueViolation, toSkillDto } from '../skills/helpers.js';
import {
  EXTRACT_JOB_KIND,
  EXTRACT_JOB_TIMEOUT_MS,
  EXTRACT_TEMPERATURE,
  EXTRACT_TIMEOUT_MS,
  MAX_CANDIDATES,
} from './constants.js';
import { buildExtractionMessages, isTimeoutError, toConventionDto, toRunDto } from './helpers.js';
import { ConventionsRepository } from './repository.js';
import { collectSamples, hasSourceSamples } from './sampling.js';
import { verifyCandidates } from './verify.js';

/**
 * Conventions extractor.
 *
 *   extract  → JobRunner job: sample files (code) → ONE structured model call →
 *              evidence check (code) → replace pending candidates
 *   list     → candidates + the latest run (status / error / counts)
 *   patch    → edit rule text, accept / reject
 *   skill    → save accepted candidates as one `convention` / `extracted` skill
 */

interface ExtractJobPayload {
  workspaceId: string;
  repoId: string;
}

/**
 * Thrown from the job handler for every failure. It carries no HTTP status or
 * network code, so JobRunner's retry predicate treats it as final: one run
 * makes at most one model call, even when that call fails.
 */
export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtractionError';
  }
}

/** Time budgets of one run — overridable so tests don't wait minutes. */
export interface ExtractTiming {
  /** The single model call. */
  modelTimeoutMs: number;
  /** The whole job; a model answer arriving after it is discarded. */
  jobTimeoutMs: number;
}

const DEFAULT_TIMING: ExtractTiming = {
  modelTimeoutMs: EXTRACT_TIMEOUT_MS,
  jobTimeoutMs: EXTRACT_JOB_TIMEOUT_MS,
};

export class ConventionsService {
  private repo: ConventionsRepository;

  constructor(
    private container: Container,
    private timing: ExtractTiming = DEFAULT_TIMING,
  ) {
    this.repo = new ConventionsRepository(container.db);
  }

  registerJobHandler(): void {
    this.container.jobs.register(
      EXTRACT_JOB_KIND,
      async (payload, { jobId }) => {
        try {
          await this.runExtraction(payload as ExtractJobPayload, jobId);
        } catch (err) {
          throw err instanceof ExtractionError ? err : new ExtractionError((err as Error).message);
        }
      },
      // Own limit (the runner default of 120s is too short for one LLM call on
      // a slow model) and never retried: one run = at most one model call.
      { timeoutMs: this.timing.jobTimeoutMs, retries: 0 },
    );
  }

  /** Enqueue a run, or return the one already queued/running for this repo. */
  async startExtraction(workspaceId: string, repoId: string): Promise<ConventionExtractAccepted> {
    const repo = await this.loadRepo(workspaceId, repoId);
    if (!repo.clonePath) {
      throw new ValidationError('This repo has not been cloned yet — wait for the clone to finish.');
    }
    const last = await this.repo.latestRun(workspaceId, repoId);
    if (last && (last.status === 'queued' || last.status === 'running')) {
      return { job_id: last.id, status: last.status };
    }
    const payload: ExtractJobPayload = { workspaceId, repoId };
    const job = await this.container.jobs.enqueue(workspaceId, EXTRACT_JOB_KIND, payload);
    // The outcome lands in the jobs row; callers poll GET /repos/:id/conventions.
    job.done.catch(() => {});
    return { job_id: job.id, status: 'queued' };
  }

  async runExtraction(payload: ExtractJobPayload, jobId: string): Promise<void> {
    const { workspaceId, repoId } = payload;
    // Same budget JobRunner enforces; checked before anything is written so a
    // late answer can't land after the run was already reported as failed.
    const deadline = Date.now() + this.timing.jobTimeoutMs;
    const repo = await this.loadRepo(workspaceId, repoId);
    if (!repo.clonePath) throw new ExtractionError('The repo has no clone on disk.');

    const samples = await collectSamples(this.container.repoIntel, repoId, repo.clonePath);
    await this.repo.recordStats(jobId, { samples: samples.length });
    if (!hasSourceSamples(samples)) {
      throw new ExtractionError(
        'No ranked source files to sample — index the repo first, then run extraction again.',
      );
    }

    const choice =
      (await getFeatureModelOverride(this.container, workspaceId, 'conventions')) ??
      defaultFeatureModel('conventions');
    const llm = await this.container.llm(choice.provider);
    let result;
    try {
      result = await llm.completeStructured({
        model: choice.model,
        schema: ConventionExtraction,
        schemaName: 'ConventionExtraction',
        messages: buildExtractionMessages(repo.fullName, samples),
        temperature: EXTRACT_TEMPERATURE,
        timeoutMs: this.timing.modelTimeoutMs,
      });
    } catch (err) {
      if (isTimeoutError(err)) {
        throw new ExtractionError(
          `The model (${choice.model}) did not answer within ${Math.round(this.timing.modelTimeoutMs / 1000)}s. ` +
            'Try again, or pick a faster model for Conventions in Settings → Feature Models.',
        );
      }
      throw err;
    }
    if (Date.now() > deadline) {
      throw new ExtractionError(
        'The run passed its time limit before the model answered; the late answer was discarded.',
      );
    }

    const files = new Map(samples.map((s) => [s.path, s.content]));
    const { kept } = verifyCandidates(result.data.conventions, files);
    const best = kept.sort((a, b) => b.confidence - a.confidence).slice(0, MAX_CANDIDATES);
    const inserted = await this.repo.replacePending(workspaceId, repoId, best);
    await this.repo.recordStats(jobId, {
      proposed: result.data.conventions.length,
      kept: inserted,
    });
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionList> {
    await this.loadRepo(workspaceId, repoId);
    const [rows, run] = await Promise.all([
      this.repo.listByRepo(workspaceId, repoId),
      this.repo.latestRun(workspaceId, repoId),
    ]);
    return { candidates: rows.map(toConventionDto), last_run: run ? toRunDto(run) : null };
  }

  async patch(workspaceId: string, id: string, patch: ConventionPatch): Promise<Convention> {
    const row = await this.repo.update(workspaceId, id, {
      ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
    });
    if (!row) throw new NotFoundError('Convention not found');
    return toConventionDto(row);
  }

  async createSkill(
    workspaceId: string,
    repoId: string,
    req: ConventionSkillRequest,
  ): Promise<SkillDetail> {
    await this.loadRepo(workspaceId, repoId);
    const ids = [...new Set(req.convention_ids)];
    const rows = await this.repo.getByIds(workspaceId, repoId, ids);
    if (rows.length !== ids.length) {
      throw new ValidationError('Some conventions were not found in this repo');
    }
    if (rows.some((r) => r.status !== 'accepted')) {
      throw new ValidationError('Only accepted conventions can go into a skill');
    }
    const skills = this.container.skillsRepo;
    if (await skills.getByName(workspaceId, req.name)) {
      throw new ValidationError(`A skill named "${req.name}" already exists`);
    }
    const evidenceFiles = [
      ...new Set(rows.map((r) => r.evidencePath).filter((p): p is string => !!p)),
    ].sort();
    try {
      const skill = await skills.insert({
        workspaceId,
        name: req.name,
        description: req.description,
        type: 'convention',
        source: 'extracted',
        body: req.body,
        evidenceFiles,
      });
      return toSkillDto({ skill, agentCount: 0 });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ValidationError(`A skill named "${req.name}" already exists`);
      }
      throw err;
    }
  }

  private async loadRepo(workspaceId: string, repoId: string) {
    const repo = await this.container.reviewRepo.getRepo(repoId);
    if (!repo || repo.workspaceId !== workspaceId) throw new NotFoundError('Repo not found');
    return repo;
  }
}
