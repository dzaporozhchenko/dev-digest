import { z } from 'zod';
import { RISK_KINDS } from './constants.js';

/**
 * Internal boundary: LLM -> server. Deliberately NO `.max()` — over-long text is
 * truncated by grounding (D12), never rejected. An unknown *string* kind maps to
 * `other` (D13); a missing / non-string kind stays a schema error (llm_invalid).
 */
const Kind = z.preprocess(
  (v) => (typeof v === 'string' && !(RISK_KINDS as readonly string[]).includes(v) ? 'other' : v),
  z.enum(RISK_KINDS),
);

export const PrBriefModelOutput = z.object({
  summary: z.string(),
  risks: z.array(
    z.object({
      kind: Kind,
      title: z.string(),
      explanation: z.string(),
      severity: z.enum(['high', 'medium', 'low']),
      file_refs: z.array(
        z.object({
          file: z.string(),
          start_line: z.number().int().nullable(),
          end_line: z.number().int().nullable(),
        }),
      ),
    }),
  ),
  review_focus: z.array(
    z.object({ file: z.string(), line: z.number().int().nullable(), reason: z.string() }),
  ),
});
export type PrBriefModelOutput = z.infer<typeof PrBriefModelOutput>;
