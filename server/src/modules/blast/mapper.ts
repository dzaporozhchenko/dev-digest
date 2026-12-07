import type {
  BlastCaller,
  BlastCallerFacts,
  BlastDegradedReason,
  BlastStats,
  ChangedSymbol,
  DownstreamImpact,
} from '@devdigest/shared';
import type { BlastResult, IndexState } from '../repo-intel/types.js';
import { SUMMARY } from './constants.js';

export interface MappedBlast {
  changed_symbols: ChangedSymbol[];
  downstream: DownstreamImpact[];
  summary: string;
  impacted_endpoints: string[];
  caller_facts: Record<string, BlastCallerFacts>;
  stats: BlastStats;
}

/**
 * Pure projection of the repo-intel `BlastResult` into the UI/MCP shape.
 * Groups callers by the changed symbol they reach, drops callers living in the
 * symbol's own declaring file(s), de-dups, and sorts symbols by caller rank.
 */
export function mapBlast(result: BlastResult): MappedBlast {
  const declFilesByName = new Map<string, Set<string>>();
  const changed_symbols: ChangedSymbol[] = [];
  for (const s of result.changedSymbols) {
    changed_symbols.push({ name: s.name, file: s.file, kind: s.kind });
    const set = declFilesByName.get(s.name) ?? new Set<string>();
    set.add(s.file);
    declFilesByName.set(s.name, set);
  }

  const facts = result.factsByFile ?? {};
  const caller_facts: Record<string, BlastCallerFacts> = {};
  const allEndpoints = new Set<string>(result.impactedEndpoints);
  const allCrons = new Set<string>();
  const allCallerKeys = new Set<string>();

  interface Group {
    name: string;
    callers: BlastCaller[];
    maxRank: number;
    endpoints: Set<string>;
    crons: Set<string>;
    seen: Set<string>;
  }
  const groups = new Map<string, Group>();
  const groupFor = (name: string): Group => {
    let g = groups.get(name);
    if (!g) {
      g = {
        name,
        callers: [],
        maxRank: -1,
        endpoints: new Set(),
        crons: new Set(),
        seen: new Set(),
      };
      groups.set(name, g);
    }
    return g;
  };
  for (const name of declFilesByName.keys()) groupFor(name);

  for (const c of result.callers) {
    if (declFilesByName.get(c.viaSymbol)?.has(c.file)) continue; // declaring file guard
    const g = groupFor(c.viaSymbol);
    const key = `${c.file}|${c.line}|${c.symbol}`;
    if (g.seen.has(key)) continue;
    g.seen.add(key);
    g.callers.push({ name: c.symbol, file: c.file, line: c.line });
    g.maxRank = Math.max(g.maxRank, c.rank);
    allCallerKeys.add(`${c.viaSymbol}|${key}`);

    const f = facts[c.file];
    if (f) {
      caller_facts[c.file] = { endpoints: [...f.endpoints], crons: [...f.crons] };
      for (const e of f.endpoints) {
        g.endpoints.add(e);
        allEndpoints.add(e);
      }
      for (const cr of f.crons) {
        g.crons.add(cr);
        allCrons.add(cr);
      }
    }
  }

  const ordered = [...groups.values()].sort(
    (a, b) =>
      b.maxRank - a.maxRank ||
      b.callers.length - a.callers.length ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );

  const downstream: DownstreamImpact[] = ordered.map((g) => ({
    symbol: g.name,
    callers: g.callers,
    endpoints_affected: [...g.endpoints],
    crons_affected: [...g.crons],
  }));

  const stats: BlastStats = {
    symbols: downstream.length,
    callers: allCallerKeys.size,
    endpoints: allEndpoints.size,
    crons: allCrons.size,
  };

  const summary =
    stats.symbols === 0
      ? SUMMARY.noSymbols
      : stats.callers === 0
        ? SUMMARY.noCallers(stats.symbols)
        : SUMMARY.withCallers(stats);

  return {
    changed_symbols,
    downstream,
    summary,
    impacted_endpoints: [...allEndpoints],
    caller_facts,
    stats,
  };
}

/** Decide the `degraded`/`reason` pair the UI shows (see notes §3). */
export function resolveDegraded(
  result: BlastResult,
  state: IndexState,
  flagOn: boolean,
): { degraded: boolean; reason: BlastDegradedReason | null } {
  if (!flagOn) return { degraded: true, reason: 'flag_off' };
  if (result.degraded) {
    if (state.status === 'failed') return { degraded: true, reason: 'index_failed' };
    return { degraded: true, reason: state.degradedReason ?? result.reason ?? 'no_data' };
  }
  if (state.status === 'partial') return { degraded: true, reason: 'index_partial' };
  return { degraded: false, reason: null };
}
