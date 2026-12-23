import { z } from 'zod';
import { Finding } from './findings.js';
import { Provider, ReviewStrategy } from './knowledge.js';

/**
 * Eval pipeline: agent-owned regression cases, run-level eval runs frozen on a
 * case snapshot, and per-case results. New file — the legacy Eval* shapes in
 * knowledge.ts / eval-ci.ts stay untouched.
 */

export const EvalExpectation = z
  .object({
    kind: z.enum(['must_find', 'must_not_flag']),
    file: z.string().min(1),
    start_line: z.number().int().min(1),
    end_line: z.number().int().min(1),
    // display-only; rendered as plain text, never fed back into a prompt
    title: z.string().optional(),
    severity: z.string().optional(),
    category: z.string().optional(),
    note: z.string().optional(),
  })
  .refine((e) => e.end_line >= e.start_line, {
    message: 'end_line must be >= start_line',
    path: ['end_line'],
  });
export type EvalExpectation = z.infer<typeof EvalExpectation>;

export const EvalCaseMeta = z.object({ title: z.string(), body: z.string().nullable() });
export type EvalCaseMeta = z.infer<typeof EvalCaseMeta>;

export const EvalCaseLastResult = z.object({
  run_id: z.string(),
  status: z.enum(['pass', 'fail', 'error']),
  summary: z.string(),
});

export const AgentEvalCase = z.object({
  id: z.string(),
  agent_id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalCaseMeta,
  expectations: z.array(EvalExpectation).min(1),
  source_finding_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  last_result: EvalCaseLastResult.nullable().optional(),
});
export type AgentEvalCase = z.infer<typeof AgentEvalCase>;

export const AgentEvalCaseInput = z.object({
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalCaseMeta,
  expectations: z.array(EvalExpectation).min(1),
  source_finding_id: z.string().optional(), // create only
});
export type AgentEvalCaseInput = z.infer<typeof AgentEvalCaseInput>;

export const EvalCaseDraft = AgentEvalCaseInput.omit({ source_finding_id: true }).extend({
  agent_id: z.string(),
  agent_name: z.string(),
  source_finding_id: z.string(),
  diff_trimmed_to: z.string().nullable(),
  existing_case_id: z.string().nullable(),
  requires_confirmation: z.boolean(),
});
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

export const EvalRunStatus = z.enum(['queued', 'running', 'done', 'partial', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

export const EvalRunStarted = z.object({ run_id: z.string(), status: z.literal('queued') });
export type EvalRunStarted = z.infer<typeof EvalRunStarted>;

export const EvalRunSummary = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  status: EvalRunStatus,
  error: z.string().nullable(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  agent_version: z.number().int(),
  provider: z.string(),
  model: z.string(),
  dataset_version: z.string(),
  cases_total: z.number().int(),
  cases_completed: z.number().int(),
  cases_errored: z.number().int(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_rate: z.number().nullable(),
  invalid_citations: z.number().int(),
  unlabeled_findings: z.number().int(),
  passed: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type EvalRunSummary = z.infer<typeof EvalRunSummary>;

export const EvalCaseResult = z.object({
  case_id: z.string(),
  case_snapshot: z.object({
    name: z.string(),
    input_diff: z.string(),
    input_meta: EvalCaseMeta,
    expectations: z.array(EvalExpectation),
  }),
  status: z.enum(['pass', 'fail', 'error']),
  error: z.string().nullable(),
  matched_must_find: z.array(EvalExpectation),
  missed_must_find: z.array(EvalExpectation),
  violated_must_not_flag: z.array(EvalExpectation),
  raw_findings: z.number().int(),
  grounded_findings: z.number().int(),
  invalid_citations: z.number().int(),
  unlabeled_findings: z.number().int(),
  findings: z.array(Finding),
  duration_ms: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

export const EvalConfigSnapshot = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  strategy: ReviewStrategy,
  skills: z.array(z.object({ id: z.string(), version: z.number().int() })),
});
export type EvalConfigSnapshot = z.infer<typeof EvalConfigSnapshot>;

export const EvalRunDetail = EvalRunSummary.extend({
  config: EvalConfigSnapshot,
  results: z.array(EvalCaseResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

export const EvalOverview = z.object({
  agents: z.array(
    z.object({
      agent_id: z.string(),
      name: z.string(),
      model: z.string(),
      case_count: z.number().int(),
      latest_run: EvalRunSummary.nullable(),
    }),
  ),
  recent_runs: z.array(EvalRunSummary).max(20),
});
export type EvalOverview = z.infer<typeof EvalOverview>;
