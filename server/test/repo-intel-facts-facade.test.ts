import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';

function build(flag: boolean, repo: Record<string, unknown>): RepoIntelService {
  const svc = new RepoIntelService({ config: { repoIntelEnabled: flag }, db: {} as never } as never);
  (svc as unknown as { repo: Record<string, unknown> }).repo = repo;
  return svc;
}

const opts = { rankLimit: 10, packageRoots: [], maxNodes: 12, maxEdges: 20 };
const boom = async () => {
  throw new Error('db down');
};

describe('RepoIntel facade — onboarding facts', () => {
  it('getGraphFacts loads edges and rank rows exactly once', async () => {
    let edgeCalls = 0;
    let rankCalls = 0;
    const svc = build(true, {
      getEdges: async () => {
        edgeCalls += 1;
        return [{ fromFile: 'a/x.ts', toFile: 'b/y.ts' }];
      },
      getRankRows: async () => {
        rankCalls += 1;
        return [
          { path: 'b/y.ts', pagerank: 0.6, hotness: 0, rank: 0.6 },
          { path: 'a/x.ts', pagerank: 0.4, hotness: 0, rank: 0.4 },
        ];
      },
    });
    const f = await svc.getGraphFacts('r', opts);
    expect(edgeCalls).toBe(1);
    expect(rankCalls).toBe(1);
    expect(f.ranked.map((r) => r.path)).toEqual(['b/y.ts', 'a/x.ts']);
    expect(f.moduleGraph.edges).toEqual([{ from: 'a', to: 'b', count: 1 }]);
  });

  it('never throws on DB errors', async () => {
    const svc = build(true, { getEdges: boom, getRankRows: boom, getAllFileFacts: boom, getRepoBasics: boom });
    await expect(svc.getGraphFacts('r', opts)).resolves.toMatchObject({ ranked: [], chains: [] });
    await expect(svc.getEndpointFacts('r')).resolves.toEqual([]);
    await expect(svc.getRepoFacts('r')).resolves.toMatchObject({ hasClone: false, structure: [] });
  });

  it('flag off: reads are empty, getRepoFacts still works without clone', async () => {
    const svc = build(false, { getRepoBasics: async () => null });
    await expect(svc.getGraphFacts('r', opts)).resolves.toMatchObject({ ranked: [] });
    await expect(svc.getEndpointFacts('r')).resolves.toEqual([]);
    await expect(svc.getRepoFacts('r')).resolves.toMatchObject({ hasClone: false });
  });

  it('getEndpointFacts flattens rows; no clone derives structure from rank paths', async () => {
    const svc = build(true, {
      getAllFileFacts: async () => [{ filePath: 'a.ts', endpoints: ['GET /x', 'POST /y'], crons: [] }],
      getRepoBasics: async () => ({ clonePath: null }),
      getRankRows: async () => [{ path: 'src/a.ts', pagerank: 1, hotness: 0, rank: 1 }],
    });
    await expect(svc.getEndpointFacts('r')).resolves.toEqual([
      { file: 'a.ts', endpoint: 'GET /x' },
      { file: 'a.ts', endpoint: 'POST /y' },
    ]);
    const f = await svc.getRepoFacts('r');
    expect(f.hasClone).toBe(false);
    expect(f.structure).toEqual([{ path: 'src', files: 1 }]);
  });
});
