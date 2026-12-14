/** Tunables for the PR Brief generator (spec D3–D14). */
import type { PrBriefFailureReason } from '@devdigest/shared';

export const GENERATE_JOB_KIND = 'brief.generate';

// --- Time budgets -----------------------------------------------------------
export const MODEL_TIMEOUT_MS = 60_000;
export const JOB_TIMEOUT_MS = 90_000;
export const STUCK_MS = 90_000;

// --- Size limits ------------------------------------------------------------
export const MAX_OUTPUT_TOKENS = 8000;
export const INPUT_TOKEN_BUDGET = 8000;
export const RECORD_MAX_BYTES = 32 * 1024;
export const RATE_LIMIT_PER_MINUTE = 10;

// --- Input caps (D7) --------------------------------------------------------
export const SPEC_DOCS_MAX = 5;
export const SPEC_TOKENS_MAX = 2500;
export const DESCRIPTION_MAX_CHARS = 4000;
export const BLAST_FILES_MAX = 30;
export const BLAST_LINES_PER_FILE_MAX = 5;
export const BLAST_ENDPOINTS_MAX = 10;
export const DIFF_FILES_MAX = 150;
export const RANGES_PER_FILE_MAX = 10;
export const INTENT_GOAL_MAX = 600;
export const INTENT_ITEMS_MAX = 10;
export const INTENT_ITEM_CHARS = 200;

// --- Output caps (D9, D12) --------------------------------------------------
export const RISKS_MAX = 5;
export const FOCUS_MAX = 7;
export const REFS_PER_RISK_MAX = 5;
export const FALLBACK_FOCUS_MAX = 3;
export const SUMMARY_MAX = 600;
export const TITLE_MAX = 80;
export const EXPLANATION_MAX = 600;
export const REASON_MAX = 200;

export const RISK_KINDS = ['security', 'db_migration', 'breaking_api', 'perf', 'deps', 'other'] as const;

/** Text for the `{{caps}}` placeholder of `brief.system.md`. */
export const CAPS_TEXT =
  `summary at most ${SUMMARY_MAX} characters; at most ${RISKS_MAX} risks; ` +
  `risk title at most ${TITLE_MAX} characters; explanation at most ${EXPLANATION_MAX} characters; ` +
  `at most ${REFS_PER_RISK_MAX} file_refs per risk; at most ${FOCUS_MAX} review_focus items; ` +
  `each focus reason at most ${REASON_MAX} characters.`;

/** Fixed per-reason text: stored, logged and shown instead of any provider/raw error (D3, D19). */
export const FAILURE_MESSAGES: Record<PrBriefFailureReason, string> = {
  llm_unconfigured: 'No API key is configured for the brief model. Add one in Settings.',
  llm_failed: 'The model call failed or timed out. Try again.',
  llm_invalid: 'The model returned an invalid brief. Try again.',
  no_files: 'This pull request has no changed files to brief.',
  job_failed: 'Brief generation failed unexpectedly. Try again.',
};

/** Truncate to `max` chars, ellipsis included in the budget. */
export function ellipsize(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}
