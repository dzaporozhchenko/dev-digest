import type { IntentSourceKind } from '@devdigest/shared';

/** Constants for the intent module (PR motivation → review context). */

/** JobRunner kind for a manual (re-)derivation. */
export const INTENT_JOB_KIND = 'intent.derive';

/** Bump when the classifier prompt/schema changes — invalidates cached intents. */
export const INTENT_PROMPT_VERSION = 'v1';

/** Structured-output schema name sent to the model. */
export const INTENT_SCHEMA_NAME = 'IntentDerivation';

/** Classifier determinism and failure budget: one call, one reprompt at most. */
export const INTENT_TEMPERATURE = 0;
export const INTENT_MODEL_MAX_RETRIES = 1;
export const INTENT_MODEL_TIMEOUT_MS = 60_000;
export const INTENT_MAX_OUTPUT_TOKENS = 1200;
/** Whole job (model call + source fetches). */
export const INTENT_JOB_TIMEOUT_MS = 120_000;

/** POST /pulls/:id/intent/derive — each call may spend one paid model call. */
export const INTENT_DERIVE_RATE_LIMIT_PER_MINUTE = 10;

// ---- source limits (chars unless noted) ------------------------------------
export const TITLE_MAX_CHARS = 300;
export const DESCRIPTION_MAX_CHARS = 4000;
/** A description counts as documentation only above this many chars. */
export const DESCRIPTION_NONTRIVIAL_CHARS = 40;
export const ISSUE_MAX_COUNT = 3;
export const ISSUE_MAX_CHARS = 4000;
export const PLAN_DOC_MAX_COUNT = 3;
export const PLAN_DOC_MAX_CHARS = 8000;
export const PLAN_DOC_MAX_BYTES = 256 * 1024;
export const PR_ADDED_DOC_MAX_COUNT = 2;
export const PR_ADDED_DOC_MAX_CHARS = 4000;
export const TICKET_KEY_MAX_COUNT = 5;
export const EXTERNAL_LINK_MAX_COUNT = 5;
export const BRANCH_MAX_CHARS = 200;
export const COMMITS_MAX_COUNT = 30;
export const COMMITS_MAX_CHARS = 3000;
export const CHANGED_PATHS_MAX_COUNT = 200;
export const CHANGED_PATHS_MAX_CHARS = 4000;
/** Total classifier input budget; what does not fit becomes skipped (reason `budget`). */
export const INPUT_BUDGET_CHARS = 24_000;

/** Extensions a plan/spec reference may have. */
export const DOC_EXTENSIONS = ['md', 'mdx', 'txt', 'rst', 'adoc', 'yaml', 'yml', 'json'] as const;

/** PR files that look like a plan/spec/ADR/RFC (their `+` lines are a source). */
export const ADDED_DOC_DIR_RE = /^docs\/(?:plans?|specs?|adr|rfcs?)\//i;
export const ADDED_DOC_NAME_RE = /(?:spec|plan|design|rfc)[^/]*\.md$/i;

/** Uppercase hyphenated tokens that look like ticket keys but are not. */
export const TICKET_KEY_PREFIX_BLOCKLIST = new Set([
  'UTF', 'SHA', 'ISO', 'MD', 'AES', 'RSA', 'HTTP', 'TLS', 'SSL', 'IEEE', 'ES', 'GPT', 'ASCII',
]);

// ---- confidence policy (deterministic; the model can only lower it) ---------
export const CONFIDENCE_CAP_DOCUMENTED = 0.95;
export const CONFIDENCE_CAP_INFERRED = 0.45;
export const CONFIDENCE_HEURISTIC = 0.2;

/** Source kinds that make an intent `documented` when used. */
export const DOCUMENTED_KINDS: IntentSourceKind[] = [
  'description',
  'linked_issue',
  'plan_doc',
  'pr_added_doc',
];

/** Stored length caps on the classifier's output (applied in code, not in the schema). */
export const OUT_INTENT_MAX_CHARS = 600;
export const OUT_ITEMS_MAX = 10;
export const OUT_ITEM_MAX_CHARS = 200;
