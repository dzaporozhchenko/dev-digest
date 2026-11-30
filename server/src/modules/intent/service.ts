import {
  IntentDerivation,
  type IntentDeriveAccepted,
  type PrIntentDetail,
  type PrIntentResponse,
  type UnifiedDiff,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import type { RunLogger } from '../../platform/run-logger.js';
import type { PullRow } from '../../db/rows.js';
import type * as schema from '../../db/schema.js';
import { loadDiff } from '../../platform/diff-loader.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import {
  INTENT_JOB_KIND,
  INTENT_JOB_TIMEOUT_MS,
  INTENT_MAX_OUTPUT_TOKENS,
  INTENT_MODEL_MAX_RETRIES,
  INTENT_MODEL_TIMEOUT_MS,
  INTENT_SCHEMA_NAME,
  INTENT_TEMPERATURE,
} from './constants.js';
import {
  buildIntentMessages,
  capConfidence,
  computeBasis,
  failureText,
  heuristicIntent,
  inputHash,
  sanitizeDerivation,
  toDetail,
  type SourceItem,
} from './helpers.js';
import { IntentRepository, type IntentWrite } from './repository.js';
import { gatherSources } from './sources.js';

type RepoRow = typeof schema.repos.$inferSelect;
type Log = { warn: (obj: unknown, msg?: string) => void; info: (obj: unknown, msg?: string) => void };

interface DeriveJobPayload {
  workspaceId: string;
  prId: string;
  force: boolean;
}

/**
 * In-process de-duplication: concurrent derivations of one PR share a promise.
 * Module-level on purpose — the review executor and the routes each own an
 * IntentService instance, and they must not both pay for the same PR.
 */
const inflight = new Map<string, Promise<PrIntentDetail>>();

/**
 * Derives, caches and serves the PR intent.
 *
 *   ensureIntent  → used by the review run (before the agent loop) and the job:
 *                   cache hit → 0 model calls; miss/stale → sources (code) →
 *                   ONE structured model call → deterministic confidence cap →
 *                   upsert. A model failure degrades to a heuristic intent.
 *   get           → the cached intent + `stale` flag
 *   startDerive   → enqueue an `intent.derive` job (manual Derive / Re-derive)
 *
 * Cost of the intent call is stored on `pr_intent` only — never added to
 * `agent_runs` (it is shared by all agents of a run).
 */
export class IntentService {
  private repo: IntentRepository;
  constructor(
    private container: Container,
    private log?: Log,
  ) {
    this.repo = new IntentRepository(container.db);
  }

  registerJobHandler(): void {
    this.container.jobs.register(
      INTENT_JOB_KIND,
      async (payload) => {
        // Plain Error on every failure: JobRunner's retry predicate retries
        // anything carrying a 5xx status (ConfigError, upstream LLM errors);
        // a plain Error keeps one derivation ≤ one paid call.
        try {
          await this.runJob(payload as DeriveJobPayload);
        } catch (err) {
          throw new Error((err as Error).message);
        }
      },
      { timeoutMs: INTENT_JOB_TIMEOUT_MS, retries: 0 },
    );
  }

  async get(workspaceId: string, prId: string): Promise<PrIntentResponse> {
    const pull = await this.container.reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const row = await this.repo.get(workspaceId, prId);
    if (!row) return null;
    const choice = await resolveFeatureModel(this.container, workspaceId, 'review_intent');
    return toDetail(row, this.hashFor(pull, choice));
  }

  async startDerive(workspaceId: string, prId: string, force: boolean): Promise<IntentDeriveAccepted> {
    const pull = await this.container.reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const payload: DeriveJobPayload = { workspaceId, prId, force };
    const job = await this.container.jobs.enqueue(workspaceId, INTENT_JOB_KIND, payload);
    // The outcome lands in the jobs row / pr_intent; the UI polls GET /pulls/:id/intent.
    job.done.catch(() => {});
    return { job_id: job.id, status: 'queued' };
  }

  private async runJob(p: DeriveJobPayload): Promise<void> {
    const pull = await this.container.reviewRepo.getPull(p.workspaceId, p.prId);
    if (!pull) throw new Error('Pull request not found');
    const repo = await this.container.reviewRepo.getRepo(pull.repoId);
    if (!repo) throw new Error('Repository not found');
    const diff = await loadDiff(this.container, this.container.reviewRepo, p.workspaceId, pull, repo);
    await this.resolve(p.workspaceId, pull, repo, diff, undefined, p.force);
  }

  /**
   * Review-run entry point. Never throws: any unexpected failure is reported
   * to the Live Log and the review proceeds without intent (returns null).
   */
  async ensureIntent(
    workspaceId: string,
    pull: PullRow,
    repo: RepoRow,
    diff: UnifiedDiff,
    runLog?: RunLogger,
  ): Promise<PrIntentDetail | null> {
    try {
      return await this.resolve(workspaceId, pull, repo, diff, runLog, false);
    } catch (err) {
      runLog?.info('Intent unavailable — reviewing without it');
      this.log?.warn({ err: (err as Error).message, prId: pull.id }, 'intent: ensureIntent failed');
      return null;
    }
  }

  private hashFor(pull: PullRow, choice: { provider: string; model: string }): string {
    return inputHash({
      headSha: pull.headSha,
      title: pull.title,
      body: pull.body,
      provider: choice.provider,
      model: choice.model,
    });
  }

  private resolve(
    workspaceId: string,
    pull: PullRow,
    repo: RepoRow,
    diff: UnifiedDiff,
    runLog: RunLogger | undefined,
    force: boolean,
  ): Promise<PrIntentDetail> {
    const existing = inflight.get(pull.id);
    if (existing) return existing;
    const p = this.derive(workspaceId, pull, repo, diff, runLog, force).finally(() => {
      inflight.delete(pull.id);
    });
    inflight.set(pull.id, p);
    return p;
  }

  private async derive(
    workspaceId: string,
    pull: PullRow,
    repo: RepoRow,
    diff: UnifiedDiff,
    runLog: RunLogger | undefined,
    force: boolean,
  ): Promise<PrIntentDetail> {
    const choice = await resolveFeatureModel(this.container, workspaceId, 'review_intent');
    const hash = this.hashFor(pull, choice);

    // A heuristic fallback is cached too, but never trusted as a hit: the next
    // run retries the model (the failure may have been a missing key / outage).
    const cached = await this.repo.get(workspaceId, pull.id);
    if (!force && cached && cached.inputHash === hash && cached.derivation === 'llm') {
      runLog?.info(
        `Intent cached (head ${cached.headSha.slice(0, 7)}, derived ${cached.derivedAt.toISOString()})`,
      );
      return toDetail(cached, hash);
    }

    const label = `${choice.provider}/${choice.model}`;
    runLog?.tool(`Deriving PR intent (${label})…`);
    const t0 = Date.now();

    const items = await gatherSources(this.container, {
      repo: { owner: repo.owner, name: repo.name },
      repoFullName: repo.fullName,
      pull,
      diff,
      commitMessages: await this.repo.commitMessages(workspaceId, pull.id),
    });
    for (const it of items) {
      // Metadata only — never the source text.
      runLog?.info(
        `intent source ${it.source.kind}${it.source.ref ? ` ${it.source.ref}` : ''}: ${it.source.status} (${it.source.chars} chars)`,
      );
    }
    const sources = items.map((i) => i.source);
    const basis = computeBasis(sources);

    const write = await this.callModel(choice, items, basis, pull, diff, runLog, t0);
    const values: IntentWrite = {
      ...write,
      basis,
      sources,
      provider: choice.provider,
      model: choice.model,
      headSha: pull.headSha,
      inputHash: hash,
      derivedAt: new Date(),
    };
    const saved = await this.repo.upsert(workspaceId, pull.id, values);
    if (!saved) throw new Error('Pull request not found');

    if (write.derivation === 'llm') {
      const used = sources.filter((s) => s.status === 'used' || s.status === 'truncated').length;
      const cost = write.costUsd === null ? '$—' : `$${write.costUsd.toFixed(4)}`;
      runLog?.result(
        `Intent derived — confidence ${write.confidence.toFixed(2)} (${basis}) · ${used} sources · ` +
          `${(write.tokensIn ?? 0).toLocaleString('en-US')}/${(write.tokensOut ?? 0).toLocaleString('en-US')} tokens · ` +
          `${cost} · ${((write.latencyMs ?? 0) / 1000).toFixed(1)}s`,
      );
    }
    return toDetail({ prId: pull.id, ...values }, hash);
  }

  /** ONE structured model call; on any failure, the heuristic intent. */
  private async callModel(
    choice: { provider: 'openai' | 'anthropic' | 'openrouter'; model: string },
    items: SourceItem[],
    basis: 'documented' | 'inferred',
    pull: PullRow,
    diff: UnifiedDiff,
    runLog: RunLogger | undefined,
    t0: number,
  ): Promise<
    Pick<
      IntentWrite,
      | 'intent' | 'inScope' | 'outOfScope' | 'confidence' | 'derivation'
      | 'tokensIn' | 'tokensOut' | 'costUsd' | 'latencyMs'
    >
  > {
    try {
      const llm = await this.container.llm(choice.provider);
      const res = await llm.completeStructured({
        model: choice.model,
        schema: IntentDerivation,
        schemaName: INTENT_SCHEMA_NAME,
        messages: buildIntentMessages(items),
        temperature: INTENT_TEMPERATURE,
        maxTokens: INTENT_MAX_OUTPUT_TOKENS,
        timeoutMs: INTENT_MODEL_TIMEOUT_MS,
        maxRetries: INTENT_MODEL_MAX_RETRIES,
      });
      const clean = sanitizeDerivation(res.data);
      if (!clean.intent) throw new Error('the model returned an empty intent');
      return {
        intent: clean.intent,
        inScope: clean.in_scope,
        outOfScope: clean.out_of_scope,
        confidence: capConfidence(res.data.confidence, basis),
        derivation: 'llm',
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        costUsd: res.costUsd,
        latencyMs: Date.now() - t0,
      };
    } catch (err) {
      const h = heuristicIntent(pull.title, diff);
      runLog?.error(
        `Intent model failed: ${failureText(err, choice.provider)} — using heuristic (confidence ${h.confidence.toFixed(2)})`,
      );
      return {
        intent: h.intent,
        inScope: h.in_scope,
        outOfScope: h.out_of_scope,
        confidence: h.confidence,
        derivation: 'heuristic',
        tokensIn: null,
        tokensOut: null,
        costUsd: null,
        latencyMs: Date.now() - t0,
      };
    }
  }
}
