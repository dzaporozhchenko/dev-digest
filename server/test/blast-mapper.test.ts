import { describe, it, expect } from 'vitest';
import { mapBlast, resolveDegraded } from '../src/modules/blast/mapper.js';
import type { BlastResult, IndexState } from '../src/modules/repo-intel/types.js';

const base = (over: Partial<BlastResult> = {}): BlastResult => ({
  changedSymbols: [],
  callers: [],
  impactedEndpoints: [],
  degraded: false,
  ...over,
});

describe('mapBlast', () => {
  it('groups callers by viaSymbol and sorts by max rank, count, name', () => {
    const r = mapBlast(
      base({
        changedSymbols: [
          { file: 'a.ts', name: 'low', kind: 'function' },
          { file: 'a.ts', name: 'high', kind: 'function' },
          { file: 'a.ts', name: 'alone', kind: 'function' },
        ],
        callers: [
          { file: 'x.ts', symbol: 'fx', viaSymbol: 'high', line: 3, rank: 0.9 },
          { file: 'y.ts', symbol: 'fy', viaSymbol: 'low', line: 4, rank: 0.2 },
          { file: 'z.ts', symbol: 'fz', viaSymbol: 'low', line: 5, rank: 0.1 },
        ],
      }),
    );
    expect(r.downstream.map((d) => d.symbol)).toEqual(['high', 'low', 'alone']);
    expect(r.downstream[1]!.callers).toHaveLength(2);
    expect(r.stats).toMatchObject({ symbols: 3, callers: 3 });
  });

  it('keeps symbols without callers (empty callers) and says so in the summary', () => {
    const r = mapBlast(base({ changedSymbols: [{ file: 'a.ts', name: 's', kind: 'function' }] }));
    expect(r.downstream).toEqual([
      { symbol: 's', callers: [], endpoints_affected: [], crons_affected: [] },
    ]);
    expect(r.summary).toContain('no downstream callers');
  });

  it('drops callers living in the declaring file of the changed symbol', () => {
    const r = mapBlast(
      base({
        changedSymbols: [{ file: 'a.ts', name: 's', kind: 'function' }],
        callers: [
          { file: 'a.ts', symbol: 'self', viaSymbol: 's', line: 1, rank: 1 },
          { file: 'b.ts', symbol: 'other', viaSymbol: 's', line: 2, rank: 1 },
        ],
      }),
    );
    expect(r.downstream[0]!.callers).toEqual([{ name: 'other', file: 'b.ts', line: 2 }]);
    expect(r.stats.callers).toBe(1);
  });

  it('separates endpoints and crons, de-dups, and fills caller_facts', () => {
    const r = mapBlast(
      base({
        changedSymbols: [{ file: 'a.ts', name: 's', kind: 'function' }],
        callers: [
          { file: 'b.ts', symbol: 'f1', viaSymbol: 's', line: 2, rank: 1 },
          { file: 'b.ts', symbol: 'f1', viaSymbol: 's', line: 2, rank: 1 },
          { file: 'c.ts', symbol: 'f2', viaSymbol: 's', line: 9, rank: 1 },
        ],
        impactedEndpoints: ['GET /x'],
        factsByFile: {
          'b.ts': { endpoints: ['GET /x', 'POST /y'], crons: ['0 * * * *'] },
          'c.ts': { endpoints: ['GET /x'], crons: [] },
        },
      }),
    );
    const d = r.downstream[0]!;
    expect(d.callers).toHaveLength(2);
    expect(d.endpoints_affected).toEqual(['GET /x', 'POST /y']);
    expect(d.crons_affected).toEqual(['0 * * * *']);
    expect(r.stats).toMatchObject({ endpoints: 2, crons: 1 });
    expect(r.caller_facts['b.ts']).toEqual({ endpoints: ['GET /x', 'POST /y'], crons: ['0 * * * *'] });
  });

  it('works without factsByFile (fallback path) but still counts flat endpoints', () => {
    const r = mapBlast(
      base({
        degraded: true,
        changedSymbols: [{ file: 'a.ts', name: 's', kind: 'function' }],
        callers: [{ file: 'b.ts', symbol: 'f', viaSymbol: 's', line: 1, rank: 0 }],
        impactedEndpoints: ['GET /z'],
      }),
    );
    expect(r.downstream[0]!.endpoints_affected).toEqual([]);
    expect(r.caller_facts).toEqual({});
    expect(r.stats.endpoints).toBe(1);
  });

  it('empty result gives the no-symbols summary', () => {
    expect(mapBlast(base()).summary).toBe('No changed symbols found in this PR.');
  });
});

describe('resolveDegraded', () => {
  const state = (over: Partial<IndexState> = {}): IndexState => ({
    repoId: 'r',
    status: 'full',
    filesIndexed: 1,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: 'sha',
    indexerVersion: 2,
    updatedAt: new Date(0),
    ...over,
  });

  it('flag off wins', () => {
    expect(resolveDegraded(base(), state(), false)).toEqual({ degraded: true, reason: 'flag_off' });
  });
  it('degraded + failed index', () => {
    expect(resolveDegraded(base({ degraded: true }), state({ status: 'failed' }), true)).toEqual({
      degraded: true,
      reason: 'index_failed',
    });
  });
  it('degraded uses state reason, then result reason, then no_data', () => {
    expect(
      resolveDegraded(
        base({ degraded: true, reason: 'no_data' }),
        state({ status: 'degraded', degradedReason: 'repo_too_large' }),
        true,
      ).reason,
    ).toBe('repo_too_large');
    expect(
      resolveDegraded(base({ degraded: true, reason: 'index_partial' }), state({ status: 'degraded' }), true)
        .reason,
    ).toBe('index_partial');
    expect(resolveDegraded(base({ degraded: true }), state({ status: 'degraded' }), true).reason).toBe(
      'no_data',
    );
  });
  it('partial index is flagged even when the facade says not degraded', () => {
    expect(resolveDegraded(base(), state({ status: 'partial' }), true)).toEqual({
      degraded: true,
      reason: 'index_partial',
    });
  });
  it('healthy index', () => {
    expect(resolveDegraded(base(), state(), true)).toEqual({ degraded: false, reason: null });
  });
});
