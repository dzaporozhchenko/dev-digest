import type {
  AgentEvalCase,
  EvalCaseResult,
  EvalConfigSnapshot,
  EvalExpectation,
  EvalRunDetail,
  EvalRunSummary,
} from '@devdigest/shared';
import type { EvalCaseRow, EvalRunResultRow, EvalRunRow } from '../../db/rows.js';
import type { EvalRunSummaryRow } from './repository.js';
import type { SnapshotCase } from './scoring.js';

/** Stored config = contract snapshot + the frozen skill prompt blocks the worker needs. */
export type StoredConfig = EvalConfigSnapshot & { skill_blocks: string[] };

export function lastResultSummary(r: EvalRunResultRow): string {
  if (r.status === 'error') return r.error ?? 'error';
  const mf = r.mustFindTotal > 0 ? `must_find ${r.mustFindMatched}/${r.mustFindTotal}` : null;
  const mn = r.violations > 0 ? `must_not_flag ${r.violations} violated` : 'must_not_flag ok';
  return [mf, mn].filter(Boolean).join(' · ');
}

export function toCaseDto(row: EvalCaseRow, last?: EvalRunResultRow): AgentEvalCase {
  const detail = last?.detail as EvalCaseResult | null | undefined;
  return {
    id: row.id,
    agent_id: row.agentId ?? row.ownerId,
    name: row.name,
    input_diff: row.inputDiff ?? '',
    input_meta: (row.inputMeta as AgentEvalCase['input_meta']) ?? { title: '', body: null },
    expectations: (row.expectedOutput as EvalExpectation[]) ?? [],
    source_finding_id: row.sourceFindingId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    last_result: last
      ? {
          run_id: last.runId,
          status: last.status === 'error' ? 'error' : (detail?.status ?? 'fail'),
          summary: lastResultSummary(last),
        }
      : null,
  };
}

export function toSnapshotCase(row: EvalCaseRow): SnapshotCase {
  const c = toCaseDto(row);
  return {
    case_id: c.id,
    name: c.name,
    input_diff: c.input_diff,
    input_meta: c.input_meta,
    expectations: c.expectations,
  };
}

export function toSummary(r: EvalRunSummaryRow): EvalRunSummary {
  return {
    id: r.id,
    agent_id: r.agentId,
    agent_name: r.agentName,
    status: r.status,
    error: r.error,
    started_at: r.startedAt.toISOString(),
    finished_at: r.finishedAt?.toISOString() ?? null,
    agent_version: r.agentVersion,
    provider: r.provider,
    model: r.model,
    dataset_version: r.datasetVersion,
    cases_total: r.casesTotal,
    cases_completed: r.casesCompleted,
    cases_errored: r.casesErrored,
    recall: r.recall,
    precision: r.precision,
    citation_rate: r.citationRate,
    invalid_citations: r.invalidCitations,
    unlabeled_findings: r.unlabeledFindings,
    passed: r.passed,
    cost_usd: r.costUsd,
  };
}

export function toDetail(r: EvalRunRow, agentName: string, results: EvalRunResultRow[]): EvalRunDetail {
  const c = r.configSnapshot as StoredConfig;
  return {
    ...toSummary({ ...r, agentName }),
    config: {
      provider: c.provider,
      model: c.model,
      system_prompt: c.system_prompt,
      strategy: c.strategy,
      skills: c.skills,
    },
    results: results.map((x) => x.detail as EvalCaseResult),
  };
}
