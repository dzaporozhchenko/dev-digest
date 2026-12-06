import { z } from 'zod';
import { RunSummary } from './trace.js';
import { ReviewRecord } from './review-api.js';

/**
 * Read-only lookups added for the MCP adapter (`mcp/`). Persisted data only —
 * none of these routes call GitHub. Existing shapes (`RunSummary`,
 * `ReviewRecord`) are reused unchanged.
 */

/** `GET /runs/:id` — one run (any status) plus its review once it is done. */
export const RunDetail = z.object({
  run: RunSummary.extend({ pr_id: z.string().nullable() }),
  /** Null while the run is running, and for failed/cancelled runs. */
  review: ReviewRecord.nullable(),
});
export type RunDetail = z.infer<typeof RunDetail>;

/** `GET /pulls/lookup?repo=owner/name&number=N` querystring. */
export const PrLookupQuery = z.object({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  number: z.coerce.number().int().min(1),
});
export type PrLookupQuery = z.infer<typeof PrLookupQuery>;

/** Minimal identity of an already-imported PR. */
export const PrRef = z.object({
  id: z.string(),
  repo_id: z.string(),
  repo_full_name: z.string(),
  number: z.number().int(),
  title: z.string(),
  author: z.string().nullable(),
  head_sha: z.string().nullable(),
});
export type PrRef = z.infer<typeof PrRef>;
