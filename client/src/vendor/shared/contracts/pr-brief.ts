import { z } from 'zod';
import { Risk, ReviewFocusItem } from './brief.js';

export const PrBriefFailureReason = z.enum([
  'llm_unconfigured',
  'llm_failed',
  'llm_invalid',
  'no_files',
  'job_failed',
]);
export type PrBriefFailureReason = z.infer<typeof PrBriefFailureReason>;

const Truncated = z.boolean();
const Absent = z.enum(['used', 'absent']);

export const PrBriefRecord = z.object({
  schema_version: z.literal(1),
  pr_id: z.string(),
  head_sha: z.string(),
  generated_at: z.string(),
  summary: z.string(),
  risks: z.array(Risk),
  review_focus: z.array(ReviewFocusItem),
  focus_source: z.enum(['model', 'fallback']),
  usage: z.object({
    provider: z.string(),
    model: z.string(),
    tokens_in: z.number().int(),
    tokens_out: z.number().int(),
    cost_usd: z.number().nullable(),
    input_tokens_estimated: z.number().int(),
    latency_ms: z.number().int(),
  }),
  provenance: z.object({
    intent: z.object({ status: Absent, stale: z.boolean().nullable(), truncated: Truncated }),
    blast: z.object({ status: Absent, caller_files: z.number().int(), truncated: Truncated }),
    diff: z.object({
      status: z.literal('used'),
      files: z.number().int(),
      files_listed: z.number().int(),
      truncated: Truncated,
    }),
    description: z.object({ status: Absent, chars: z.number().int(), truncated: Truncated }),
    specs: z.object({
      status: Absent,
      docs: z.array(
        z.object({ path: z.string(), status: z.enum(['used', 'truncated', 'skipped']) }),
      ),
      truncated: Truncated,
    }),
  }),
  grounding: z.object({
    risks_dropped: z.number().int(),
    refs_dropped: z.number().int(),
    focus_dropped: z.number().int(),
    lines_repaired: z.number().int(),
  }),
});
export type PrBriefRecord = z.infer<typeof PrBriefRecord>;

export const PrBriefState = z.object({
  state: z.enum(['none', 'generating', 'ready']),
  job: z
    .object({
      id: z.string(),
      status: z.enum(['queued', 'running']),
      started_at: z.string().nullable(),
    })
    .nullable(),
  brief: PrBriefRecord.nullable(),
  stale: z.boolean(),
  last_attempt: z
    .object({
      at: z.string(),
      reason: PrBriefFailureReason,
      message: z.string().nullable(),
    })
    .nullable(),
});
export type PrBriefState = z.infer<typeof PrBriefState>;

export const PrBriefGenerateAccepted = z.object({
  job_id: z.string(),
  status: z.enum(['queued', 'running']),
});
export type PrBriefGenerateAccepted = z.infer<typeof PrBriefGenerateAccepted>;
