import { describe, it, expect } from 'vitest';
import { buildModuleGraph, moduleOf, ROOT_MODULE } from '../src/modules/repo-intel/facts/module-graph.js';
import { listLayout, packageRootsFrom, structureFromPaths } from '../src/modules/repo-intel/facts/layout.js';
import type { ListerFs } from '../src/modules/repo-intel/facts/layout.js';

const e = (fromFile: string, toFile: string) => ({ fromFile, toFile });

describe('moduleOf', () => {
  it('top dir, or top/second for package roots, root files grouped', () => {
    const roots = ['packages/a', 'packages/b'];
    expect(moduleOf('src/x/y.ts', [])).toBe('src');
    expect(moduleOf('packages/a/src/i.ts', roots)).toBe('packages/a');
    expect(moduleOf('packages/c/i.ts', roots)).toBe('packages');
    expect(moduleOf('index.ts', roots)).toBe(ROOT_MODULE);
  });
});

describe('buildModuleGraph', () => {
  it('drops self-edges and keeps a cycle as two directed edges', () => {
    const g = buildModuleGraph(
      [e('a/x.ts', 'b/y.ts'), e('b/y.ts', 'a/x.ts'), e('a/x.ts', 'a/z.ts')],
      [
        { path: 'a/x.ts', rank: 2 },
        { path: 'b/y.ts', rank: 1 },
      ],
      [],
    );
    expect(g.edges.map((x) => `${x.from}>${x.to}`).sort()).toEqual(['a>b', 'b>a']);
    expect(g.truncated).toBe(false);
  });

  it('caps at 12 nodes (by summed rank) and 20 edges, flags truncated, deterministic', () => {
    const ranked = Array.from({ length: 30 }, (_, i) => ({ path: `m${String(i).padStart(2, '0')}/f.ts`, rank: i }));
    const edges = [];
    for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) if (i !== j) edges.push(e(`m${String(i).padStart(2, '0')}/f.ts`, `m${String(j).padStart(2, '0')}/f.ts`));
    const g1 = buildModuleGraph(edges, ranked, []);
    const g2 = buildModuleGraph([...edges].reverse(), [...ranked].reverse(), []);
    expect(g1.nodes).toHaveLength(12);
    expect(g1.nodes[0]?.id).toBe('m29');
    expect(g1.edges).toHaveLength(20);
    expect(g1.truncated).toBe(true);
    expect(g2).toEqual(g1);
  });

  it('counts collapsed edges', () => {
    const g = buildModuleGraph([e('a/1.ts', 'b/1.ts'), e('a/2.ts', 'b/1.ts')], [], []);
    expect(g.edges).toEqual([{ from: 'a', to: 'b', count: 2 }]);
  });
});

describe('layout', () => {
  it('structure: <=25 entries, depth 2 only for package roots, truncated total recorded', () => {
    const paths = [];
    for (let d = 0; d < 30; d++) paths.push(`dir${String(d).padStart(2, '0')}/a.ts`);
    const roots = packageRootsFrom(['pk/a/package.json', 'pk/b/package.json', 'solo/x/package.json']);
    expect(roots).toEqual(['pk/a', 'pk/b']);
    paths.push('pk/a/src/i.ts', 'pk/b/i.ts', 'solo/x/i.ts');
    const { structure, total } = structureFromPaths(paths, roots);
    expect(structure).toHaveLength(25);
    expect(total).toBe(34); // 30 dirs + pk + pk/a + pk/b + solo
    expect(structure.some((s) => s.path === 'solo/x')).toBe(false);
  });

  function fakeFs(tree: Record<string, Array<[string, 'f' | 'd' | 'l']>>, calls: string[]): ListerFs {
    return {
      async readdir(path) {
        calls.push(path);
        return (tree[path] ?? []).map(([name, k]) => ({ name, isDirectory: k === 'd', isSymbolicLink: k === 'l' }));
      },
    };
  }

  it('lists names only, skips symlinks and excluded dirs, finds candidates', async () => {
    const calls: string[] = [];
    const fs = fakeFs(
      {
        '/r': [['README.md', 'f'], ['package.json', 'f'], ['.env', 'f'], ['.env.example', 'f'], ['linkdir', 'l'], ['node_modules', 'd'], ['src', 'd'], ['.github', 'd'], ['pnpm-lock.yaml', 'f']],
        '/r/src': [['a.ts', 'f']],
        '/r/.github': [['workflows', 'd']],
        '/r/.github/workflows': [['ci.yml', 'f']],
      },
      calls,
    );
    const l = await listLayout('/r', { fs });
    expect(calls).not.toContain('/r/node_modules');
    expect(calls).not.toContain('/r/linkdir');
    expect(l.candidates.readme).toEqual(['README.md']);
    expect(l.candidates.envExample).toEqual(['.env.example']);
    expect(l.candidates.ci).toEqual(['.github/workflows/ci.yml']);
    expect(l.candidates.lockfiles).toEqual(['pnpm-lock.yaml']);
    expect(JSON.stringify(l)).not.toContain('"/.env"');
    expect(l.listing.truncated).toBe(false);
  });

  it('entry / depth / time limits set listing.truncated', async () => {
    const tree = { '/r': [['a', 'd'], ['x.ts', 'f'], ['y.ts', 'f']] as Array<[string, 'f' | 'd']>, '/r/a': [['b', 'd']] as Array<[string, 'f' | 'd']> };
    expect((await listLayout('/r', { fs: fakeFs(tree, []), maxEntries: 2 })).listing.truncated).toBe(true);
    expect((await listLayout('/r', { fs: fakeFs(tree, []), maxDepth: 2 })).listing.truncated).toBe(true);
    let t = 0;
    const l = await listLayout('/r', { fs: fakeFs(tree, []), now: () => (t += 2000), budgetMs: 1000 });
    expect(l.listing.truncated).toBe(true);
  });
});
