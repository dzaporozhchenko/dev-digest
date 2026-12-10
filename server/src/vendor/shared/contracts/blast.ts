import { z } from 'zod';
import { BlastRadius, PrHistory } from './brief.js';

/**
 * Blast radius route payloads (`GET /pulls/:id/blast`, `GET /pulls/:id/history`).
 * Extends the stable `BlastRadius` brief shape — it is not modified.
 */

export const BlastDegradedReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const BlastCallerFacts = z.object({
  endpoints: z.array(z.string()),
  crons: z.array(z.string()),
});
export type BlastCallerFacts = z.infer<typeof BlastCallerFacts>;

export const BlastStats = z.object({
  symbols: z.number().int(),
  callers: z.number().int(),
  endpoints: z.number().int(),
  crons: z.number().int(),
});
export type BlastStats = z.infer<typeof BlastStats>;

export const BlastLimits = z.object({
  max_callers_per_symbol: z.number().int(),
  bfs_depth: z.number().int(),
});
export type BlastLimits = z.infer<typeof BlastLimits>;

export const BlastRadiusResponse = BlastRadius.extend({
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
  repo_id: z.string(),
  repo_full_name: z.string(),
  head_sha: z.string(),
  /** Commit the caller line numbers belong to (index snapshot, else PR head). */
  link_sha: z.string(),
  impacted_endpoints: z.array(z.string()),
  /** Per caller file: endpoints and crons reachable from it. */
  caller_facts: z.record(BlastCallerFacts),
  stats: BlastStats,
  limits: BlastLimits,
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;

export const PrHistoryResponse = PrHistory;
export type PrHistoryResponse = z.infer<typeof PrHistoryResponse>;
