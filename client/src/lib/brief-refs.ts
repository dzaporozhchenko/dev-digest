/* brief-refs.ts — parse a model file_ref ("path", "path:12" or "path:12-20") against known diff paths. */

/** Longest known path wins, so a path that itself contains ":<digits>" still resolves. */
export function resolveRef(
  ref: string,
  knownPaths: readonly string[],
): { file: string; line: number | null } | null {
  let best: string | null = null;
  for (const p of knownPaths) {
    if ((ref === p || ref.startsWith(`${p}:`)) && (best === null || p.length > best.length)) best = p;
  }
  if (best === null) return null;
  const m = /^(\d+)(?:-\d+)?$/.exec(ref.slice(best.length + 1));
  return { file: best, line: m ? Number(m[1]) : null };
}
