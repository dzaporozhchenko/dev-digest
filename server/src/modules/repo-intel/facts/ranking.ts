import type { RankedFileRow } from '../types.js';
import { isJunkPathRooted } from './junk.js';

export interface RankInputRow {
  path: string;
  pagerank: number;
  hotness: number;
}

/**
 * Reading-path order (D5): score = pagerank x (1 + hotness) DESC, then import
 * in-degree DESC, then path ASC (last resort). Junk paths are excluded.
 * `inDegree` counts edges pointing at the file (self-edges ignored).
 */
export function rankFiles(
  rows: RankInputRow[],
  edges: Array<{ fromFile: string; toFile: string }>,
  limit: number,
): RankedFileRow[] {
  if (limit <= 0) return [];
  const inDeg = new Map<string, number>();
  for (const e of edges) {
    if (e.fromFile === e.toFile) continue;
    inDeg.set(e.toFile, (inDeg.get(e.toFile) ?? 0) + 1);
  }
  return rows
    .filter((r) => !isJunkPathRooted(r.path))
    .map((r) => ({
      path: r.path,
      pagerank: r.pagerank,
      hotness: r.hotness,
      score: r.pagerank * (1 + r.hotness),
      inDegree: inDeg.get(r.path) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.inDegree - a.inDegree ||
        (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    )
    .slice(0, limit);
}
