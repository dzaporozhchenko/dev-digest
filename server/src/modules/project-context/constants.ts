/** Tunables for the Project Context Folder (reader + run-time injection). */

/** Stop scanning a checkout after this many documents (listing is `truncated`). */
export const MAX_CONTEXT_DOCS_LISTED = 500;

/** Hard cap on directory entries visited per scan, so a huge monorepo can't stall a request. */
export const MAX_SCAN_ENTRIES = 50_000;

/** Deepest directory level the reader descends into. */
export const MAX_SCAN_DEPTH = 16;

/** Largest single markdown document the reader will list, preview or inject. */
export const MAX_CONTEXT_DOC_BYTES = 256 * 1024;

/**
 * Token budget for the whole `## Project context` block of one run. Documents
 * are added in attachment order; the one that crosses the budget is cut, the
 * rest are skipped (both logged + flagged in the trace).
 */
export const MAX_PROJECT_CONTEXT_TOKENS = 16_000;

/** Below this many remaining tokens a further document is skipped instead of cut. */
export const MIN_DOC_TOKENS_TO_INCLUDE = 200;

/** Directory names never descended into (build output, deps, VCS metadata). */
export const SKIPPED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.turbo',
  '.cache',
  'vendor',
  'target',
  '__pycache__',
  '.venv',
]);

/** Directory names that classify a document's type (nearest one wins). */
export const TYPE_DIRS = ['specs', 'docs', 'insights'] as const;
