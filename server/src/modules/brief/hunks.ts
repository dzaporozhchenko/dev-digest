/** New-side line range `[start, end]` (inclusive) of one hunk. */
export type Range = readonly [number, number];

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/**
 * New-side ranges from the `@@ -a,b +s,n @@` headers only (D8). The patch body is
 * never returned; deletion-only hunks (`n = 0`) have no new-side lines and are skipped.
 */
export function newSideRanges(patch: string | null | undefined): Range[] {
  const out: Range[] = [];
  for (const line of (patch ?? '').split('\n')) {
    const m = HUNK.exec(line);
    if (!m) continue;
    const start = Number(m[1]);
    const n = m[2] === undefined ? 1 : Number(m[2]);
    if (n > 0) out.push([start, start + n - 1]);
  }
  return out;
}
