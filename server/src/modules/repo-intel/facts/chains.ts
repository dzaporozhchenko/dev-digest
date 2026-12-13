import { CRITICAL_CHAIN_DEPTH, CRITICAL_CHAIN_ROOTS } from './constants.js';

/**
 * Dependency chains from the highest-ranked files. For each of the top roots,
 * greedily follow the highest-ranked import target up to CRITICAL_CHAIN_DEPTH
 * hops; a chain never revisits a file. `ranked` must be sorted by rank DESC.
 * Moved verbatim from `RepoIntelService.getCriticalPaths`.
 */
export function criticalChains(
  edges: Array<{ fromFile: string; toFile: string }>,
  ranked: Array<{ path: string; rank: number }>,
): string[][] {
  if (edges.length === 0) return [];
  const rankOf = new Map(ranked.map((r) => [r.path, r.rank]));

  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const arr = adj.get(e.fromFile);
    if (arr) arr.push(e.toFile);
    else adj.set(e.fromFile, [e.toFile]);
  }

  const roots = ranked.slice(0, CRITICAL_CHAIN_ROOTS).map((r) => r.path);
  const paths: string[][] = [];
  const seenPaths = new Set<string>();
  for (const root of roots) {
    const chain = [root];
    const inChain = new Set(chain);
    let cur = root;
    for (let depth = 0; depth < CRITICAL_CHAIN_DEPTH; depth += 1) {
      const next = (adj.get(cur) ?? [])
        .filter((t) => !inChain.has(t))
        .sort((a, b) => (rankOf.get(b) ?? 0) - (rankOf.get(a) ?? 0))[0];
      if (!next) break;
      chain.push(next);
      inChain.add(next);
      cur = next;
    }
    if (chain.length < 2) continue;
    const key = chain.join('>');
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);
    paths.push(chain);
  }
  return paths;
}
