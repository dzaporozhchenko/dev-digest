import type { ModuleGraph } from '../types.js';
import { MODULE_GRAPH_MAX_EDGES, MODULE_GRAPH_MAX_NODES } from './constants.js';

/** Module id of root-level files. */
export const ROOT_MODULE = '(root)';

/**
 * A module is a top-level directory, or `top/second` when `top/second` is a
 * detected package root (a top dir containing several packages).
 */
export function moduleOf(path: string, packageRoots: string[]): string {
  const parts = path.split('/');
  if (parts.length < 2) return ROOT_MODULE;
  const top = parts[0] as string;
  if (parts.length >= 3) {
    const two = `${top}/${parts[1]}`;
    if (packageRoots.includes(two)) return two;
  }
  return top;
}

/**
 * Collapse the file import graph to modules. <= maxNodes nodes (by summed
 * rank), <= maxEdges edges (by count), no self-edges; a cycle stays as two
 * directed edges. Deterministic: ties break by id / (from,to) ascending.
 */
export function buildModuleGraph(
  edges: Array<{ fromFile: string; toFile: string }>,
  ranked: Array<{ path: string; rank: number }>,
  packageRoots: string[],
  opts: { maxNodes?: number; maxEdges?: number } = {},
): ModuleGraph {
  const maxNodes = opts.maxNodes ?? MODULE_GRAPH_MAX_NODES;
  const maxEdges = opts.maxEdges ?? MODULE_GRAPH_MAX_EDGES;

  const rankSum = new Map<string, { rank: number; files: number }>();
  for (const r of ranked) {
    const id = moduleOf(r.path, packageRoots);
    const cur = rankSum.get(id) ?? { rank: 0, files: 0 };
    cur.rank += r.rank;
    cur.files += 1;
    rankSum.set(id, cur);
  }

  const pair = new Map<string, { from: string; to: string; count: number }>();
  for (const e of edges) {
    const from = moduleOf(e.fromFile, packageRoots);
    const to = moduleOf(e.toFile, packageRoots);
    if (from === to) continue;
    for (const id of [from, to]) if (!rankSum.has(id)) rankSum.set(id, { rank: 0, files: 0 });
    const key = `${from}\0${to}`;
    const cur = pair.get(key);
    if (cur) cur.count += 1;
    else pair.set(key, { from, to, count: 1 });
  }

  const allNodes = [...rankSum.entries()]
    .map(([id, v]) => ({ id, rank: v.rank, files: v.files }))
    .sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const nodes = allNodes.slice(0, maxNodes);
  const keep = new Set(nodes.map((n) => n.id));

  const eligible = [...pair.values()]
    .filter((e) => keep.has(e.from) && keep.has(e.to))
    .sort(
      (a, b) =>
        b.count - a.count ||
        (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) ||
        (a.to < b.to ? -1 : a.to > b.to ? 1 : 0),
    );
  const outEdges = eligible.slice(0, maxEdges);

  const truncated = allNodes.length > nodes.length || pair.size > outEdges.length;
  return { nodes, edges: outEdges, truncated };
}
