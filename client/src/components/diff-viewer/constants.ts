/** Constants for the DiffViewer. */

/** Files with this many or fewer changed lines start expanded. */
export const AUTO_EXPAND_MAX_LINES = 200;

/** How long the deep-link target line stays highlighted. */
export const TARGET_HIGHLIGHT_MS = 2500;

/** Deep-link target: a file, optionally a line (`null` → file only). */
export interface DiffTarget {
  file: string;
  line: number | null;
}

/** Matches a unified-diff hunk header, e.g. `@@ -1,2 +1,3 @@`. */
export const HUNK_HEADER_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
