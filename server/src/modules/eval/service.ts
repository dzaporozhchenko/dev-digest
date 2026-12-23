import type {
  AgentEvalCase,
  AgentEvalCaseInput,
  EvalCaseDraft,
  EvalExpectation,
  EvalOverview,
  EvalRunDetail,
  EvalRunSummary,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { loadDiff } from '../../platform/diff-loader.js';
import { EvalRepository } from './repository.js';
import { toCaseDto, toDetail, toSummary } from './mappers.js';
import { trimDiff, validateCaseInput } from './validation.js';

const conflict = (message: string, details: unknown) => new AppError('conflict', message, 409, details);
const isUnique = (e: unknown) =>
  (e as { code?: string })?.code === '23505' || (e as { cause?: { code?: string } })?.cause?.code === '23505';

export class EvalService {
  readonly repo: EvalRepository;
  constructor(private container: Container) {
    this.repo = new EvalRepository(container.db);
  }

  /** Boot reaper (AC-22). */
  reapStaleRuns(): Promise<number> {
    return this.repo.reapStale();
  }

  private async agentOrThrow(ws: string, agentId: string) {
    const agent = await this.container.agentsRepo.getById(ws, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  /** Finding + tenancy + eligibility (AC-44, AC-51). Returns the owning agent id. */
  private async eligibleFinding(ws: string, findingId: string) {
    const ctx = await this.container.reviewRepo.findingContext(findingId);
    if (!ctx || ctx.pull.workspaceId !== ws) throw new NotFoundError('Finding not found');
    const { finding, review, pull } = ctx;
    if (!finding.acceptedAt && !finding.dismissedAt)
      throw new ValidationError('Finding must be accepted or dismissed first');
    if (!review.agentId) throw new ValidationError('Finding was not produced by an agent');
    return { finding, review, pull, agentId: review.agentId };
  }

  async draft(ws: string, findingId: string): Promise<EvalCaseDraft> {
    const { finding, pull, agentId } = await this.eligibleFinding(ws, findingId);
    const agent = await this.container.agentsRepo.getById(ws, agentId);
    if (!agent) throw new ValidationError('The agent that produced this finding no longer exists');
    const existing = await this.repo.getCaseBySource(ws, findingId);

    let raw: string;
    try {
      const repoRow = await this.container.reviewRepo.getRepo(pull.repoId);
      if (!repoRow) throw new Error('repository not found');
      const diff = await loadDiff(this.container, this.container.reviewRepo, ws, pull, repoRow);
      if (diff.files.length === 0) throw new Error('the PR diff has no files');
      raw = diff.raw;
    } catch (e) {
      throw new ExternalServiceError(`Could not load the PR diff: ${(e as Error).message}`);
    }
    const { diff, trimmed_to } = trimDiff(raw, finding.file);
    const kind = finding.acceptedAt ? 'must_find' : 'must_not_flag';
    return {
      agent_id: agent.id,
      agent_name: agent.name,
      name: finding.title.slice(0, 80),
      input_diff: diff,
      input_meta: { title: pull.title, body: pull.body ?? null },
      expectations: [
        {
          kind,
          file: finding.file,
          start_line: finding.startLine,
          end_line: finding.endLine,
          title: finding.title,
          severity: finding.severity,
          category: finding.category,
        },
      ],
      source_finding_id: finding.id,
      diff_trimmed_to: trimmed_to,
      existing_case_id: existing?.id ?? null,
      requires_confirmation: kind === 'must_not_flag',
    };
  }

  async listCases(ws: string, agentId: string): Promise<AgentEvalCase[]> {
    await this.agentOrThrow(ws, agentId);
    const [rows, last] = await Promise.all([this.repo.listCases(ws, agentId), this.repo.lastResults(ws, agentId)]);
    return rows.map((r) => toCaseDto(r, last.get(r.id)));
  }

  private async assertNameFree(ws: string, agentId: string, name: string, selfId?: string) {
    const dup = await this.repo.getCaseByName(ws, agentId, name);
    if (dup && dup.id !== selfId)
      throw conflict('A case with this name already exists', { field: 'name', case_id: dup.id });
  }

  async createCase(ws: string, agentId: string, input: AgentEvalCaseInput): Promise<AgentEvalCase> {
    await this.agentOrThrow(ws, agentId);
    if (input.source_finding_id) {
      const f = await this.eligibleFinding(ws, input.source_finding_id);
      if (f.agentId !== agentId) throw new ValidationError('Finding belongs to a different agent');
      const dup = await this.repo.getCaseBySource(ws, input.source_finding_id);
      if (dup) throw conflict('An eval case already exists for this finding', { case_id: dup.id });
    }
    validateCaseInput(input);
    await this.assertNameFree(ws, agentId, input.name);
    try {
      const row = await this.repo.insertCase({
        workspaceId: ws,
        ownerKind: 'agent',
        ownerId: agentId,
        agentId,
        sourceFindingId: input.source_finding_id ?? null,
        name: input.name,
        inputDiff: input.input_diff,
        inputMeta: input.input_meta,
        expectedOutput: input.expectations,
      });
      return toCaseDto(row);
    } catch (e) {
      if (isUnique(e)) throw conflict('Eval case already exists', { field: 'name' });
      throw e;
    }
  }

  async updateCase(ws: string, id: string, input: AgentEvalCaseInput): Promise<AgentEvalCase> {
    const cur = await this.repo.getCase(ws, id);
    if (!cur || !cur.agentId) throw new NotFoundError('Eval case not found');
    validateCaseInput(input);
    await this.assertNameFree(ws, cur.agentId, input.name, id);
    const row = await this.repo.updateCase(ws, id, {
      name: input.name,
      inputDiff: input.input_diff,
      inputMeta: input.input_meta,
      expectedOutput: input.expectations as EvalExpectation[],
    });
    if (!row) throw new NotFoundError('Eval case not found');
    return toCaseDto(row);
  }

  async deleteCase(ws: string, id: string): Promise<void> {
    if (!(await this.repo.deleteCase(ws, id))) throw new NotFoundError('Eval case not found');
  }

  async listRuns(ws: string, agentId: string): Promise<EvalRunSummary[]> {
    await this.agentOrThrow(ws, agentId);
    return (await this.repo.listRuns(ws, agentId)).map(toSummary);
  }

  async getRun(ws: string, id: string): Promise<EvalRunDetail> {
    const run = await this.repo.getRun(ws, id);
    if (!run) throw new NotFoundError('Eval run not found');
    const agent = await this.container.agentsRepo.getById(ws, run.agentId);
    return toDetail(run, agent?.name ?? '', await this.repo.listResults(run.id));
  }

  async overview(ws: string): Promise<EvalOverview> {
    const [agents, counts, latest, recent] = await Promise.all([
      this.container.agentsRepo.list(ws),
      this.repo.caseCounts(ws),
      this.repo.latestFinished(ws),
      this.repo.recentRuns(ws, 20),
    ]);
    const latestBy = new Map(latest.map((r) => [r.agentId, r]));
    const hasRun = new Set(
      (await this.repo.recentRuns(ws, 1000)).map((r) => r.agentId), // shortcut: agents with runs beyond 1000 rows are rare
    );
    return {
      agents: agents
        .filter((a) => (counts.get(a.id) ?? 0) > 0 || hasRun.has(a.id))
        .map((a) => ({
          agent_id: a.id,
          name: a.name,
          model: a.model,
          case_count: counts.get(a.id) ?? 0,
          latest_run: latestBy.has(a.id) ? toSummary(latestBy.get(a.id)!) : null,
        })),
      recent_runs: recent.map(toSummary),
    };
  }
}
