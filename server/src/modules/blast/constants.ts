/** Blast module tunables and deterministic summary templates (no LLM). */

/** Summary templates for `BlastRadiusResponse.summary`. */
export const SUMMARY = {
  noSymbols: 'No changed symbols found in this PR.',
  noCallers: (symbols: number) =>
    `${symbols} changed ${plural(symbols, 'symbol')}, no downstream callers found.`,
  withCallers: (s: { symbols: number; callers: number; endpoints: number; crons: number }) => {
    const parts = [
      `${s.symbols} changed ${plural(s.symbols, 'symbol')}`,
      `${s.callers} ${plural(s.callers, 'caller')}`,
      `${s.endpoints} ${plural(s.endpoints, 'endpoint')}`,
    ];
    if (s.crons > 0) parts.push(`${s.crons} ${plural(s.crons, 'cron')}`);
    return `${parts.join(', ')}.`;
  },
} as const;

function plural(n: number, word: string): string {
  return n === 1 ? word : `${word}s`;
}

/** Log message for the route's index read. */
export const BLAST_LOG_MESSAGE = 'blast: read repo-intel index';

// --- Prior PRs (GET /pulls/:id/history) ------------------------------------
/** Largest PR files (by changed lines) probed for history. */
export const HISTORY_MAX_FILES = 5;
/** Commits fetched per file. */
export const HISTORY_COMMITS_PER_FILE = 10;
/** Total distinct commits resolved to PRs. */
export const HISTORY_MAX_COMMITS = 15;
/** PRs returned. */
export const HISTORY_MAX_PRS = 5;
/** Overall wall-clock budget for the GitHub calls. */
export const HISTORY_BUDGET_MS = 8000;
