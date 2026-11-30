import { z } from 'zod';
import { Intent } from './brief.js';
import { PrIntentRecord } from './review-api.js';

/**
 * Intent layer: the derived motivation of a PR (goal, in/out of scope), how
 * confident we are, and which sources it was derived from. Extends the
 * existing `Intent` / `PrIntentRecord` shapes — those stay untouched.
 */

export const IntentSourceKind = z.enum([
  'title',
  'description',
  'linked_issue',
  'plan_doc',
  'pr_added_doc',
  'ticket_key',
  'external_link',
  'branch',
  'commits',
  'changed_paths',
]);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

/** used = fed to the model; truncated = partially; skipped = deliberately not
 *  loaded (external URL, other repo, budget); unresolved = could not be loaded
 *  (no token, 404, network). */
export const IntentSourceStatus = z.enum(['used', 'truncated', 'skipped', 'unresolved']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

export const IntentSource = z.object({
  kind: IntentSourceKind,
  /** Short reference: `#12`, a repo path, a ticket key or a bare host. Never content. */
  ref: z.string(),
  status: IntentSourceStatus,
  chars: z.number().int(),
  reason: z.string().nullable(),
});
export type IntentSource = z.infer<typeof IntentSource>;

export const IntentBasis = z.enum(['documented', 'inferred']);
export type IntentBasis = z.infer<typeof IntentBasis>;

export const IntentDerivationKind = z.enum(['llm', 'heuristic']);
export type IntentDerivationKind = z.infer<typeof IntentDerivationKind>;

/** Structured output of the intent classifier model. */
export const IntentDerivation = Intent.extend({
  confidence: z.number(),
});
export type IntentDerivation = z.infer<typeof IntentDerivation>;

export const PrIntentDetail = PrIntentRecord.extend({
  confidence: z.number(),
  basis: IntentBasis,
  derivation: IntentDerivationKind,
  sources: z.array(IntentSource),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  latency_ms: z.number().int().nullable(),
  head_sha: z.string(),
  derived_at: z.string(),
  /** True when the PR head / title / body / model changed since derivation. */
  stale: z.boolean(),
});
export type PrIntentDetail = z.infer<typeof PrIntentDetail>;

export const PrIntentResponse = PrIntentDetail.nullable();
export type PrIntentResponse = z.infer<typeof PrIntentResponse>;

export const IntentDeriveRequest = z.object({ force: z.boolean().optional() });
export type IntentDeriveRequest = z.infer<typeof IntentDeriveRequest>;

export const IntentDeriveAccepted = z.object({
  job_id: z.string(),
  status: z.string(),
});
export type IntentDeriveAccepted = z.infer<typeof IntentDeriveAccepted>;
