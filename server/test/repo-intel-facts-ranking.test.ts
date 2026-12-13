import { describe, it, expect } from 'vitest';
import { rankFiles } from '../src/modules/repo-intel/facts/ranking.js';
import { criticalChains } from '../src/modules/repo-intel/facts/chains.js';
import { isJunkPath, isJunkPathRooted } from '../src/modules/repo-intel/facts/junk.js';

const row = (path: string, pagerank: number, hotness = 0) => ({ path, pagerank, hotness });
const edge = (fromFile: string, toFile: string) => ({ fromFile, toFile });

describe('rankFiles (D5)', () => {
  it('orders by pagerank x (1 + hotness), not alphabetically', () => {
    const out = rankFiles([row('a.ts', 0.1), row('b.ts', 0.2), row('c.ts', 0.1, 3)], [], 10);
    expect(out.map((r) => r.path)).toEqual(['c.ts', 'b.ts', 'a.ts']);
    expect(out[0]?.score).toBeCloseTo(0.4);
  });

  it('ties break by in-degree desc, then path asc', () => {
    const rows = [row('z.ts', 0.5), row('m.ts', 0.5), row('a.ts', 0.5), row('b.ts', 0.5)];
    const edges = [edge('x.ts', 'z.ts'), edge('y.ts', 'z.ts'), edge('x.ts', 'm.ts'), edge('q.ts', 'q.ts')];
    const out = rankFiles(rows, edges, 10);
    expect(out.map((r) => r.path)).toEqual(['z.ts', 'm.ts', 'a.ts', 'b.ts']);
    expect(out.map((r) => r.inDegree)).toEqual([2, 1, 0, 0]);
  });

  it('excludes junk even when it has the top rank, including root-level test/', () => {
    const out = rankFiles(
      [row('src/foo.test.ts', 9), row('test/helper.ts', 8), row('types.d.ts', 7), row('vitest.config.ts', 6), row('src/ok.ts', 1)],
      [],
      10,
    );
    expect(out.map((r) => r.path)).toEqual(['src/ok.ts']);
  });

  it('respects the limit', () => {
    const rows = Array.from({ length: 20 }, (_, i) => row(`f${String(i).padStart(2, '0')}.ts`, 1));
    expect(rankFiles(rows, [], 8)).toHaveLength(8);
    expect(rankFiles(rows, [], 0)).toEqual([]);
  });
});

describe('isJunkPath(Rooted)', () => {
  it('legacy semantics unchanged; rooted also catches leading-segment dirs', () => {
    expect(isJunkPath('test/x.ts')).toBe(false);
    expect(isJunkPathRooted('test/x.ts')).toBe(true);
    expect(isJunkPathRooted('migrations/0001.sql')).toBe(true);
    expect(isJunkPathRooted('src/app.ts')).toBe(false);
  });
});

describe('criticalChains', () => {
  const ranked = [
    { path: 'a.ts', rank: 5 },
    { path: 'b.ts', rank: 4 },
    { path: 'c.ts', rank: 3 },
  ];
  it('follows highest-ranked import, never revisits a file (cycle A<->B)', () => {
    const chains = criticalChains([edge('a.ts', 'b.ts'), edge('b.ts', 'a.ts'), edge('b.ts', 'c.ts')], ranked);
    expect(chains[0]).toEqual(['a.ts', 'b.ts', 'c.ts']);
    for (const ch of chains) expect(new Set(ch).size).toBe(ch.length);
  });
  it('returns [] without edges and drops single-node chains', () => {
    expect(criticalChains([], ranked)).toEqual([]);
    expect(criticalChains([edge('x.ts', 'y.ts')], ranked)).toEqual([]);
  });
});
