import type { IndexState, RepoFacts, GraphFacts } from '../../src/modules/repo-intel/types.js';
import type { TourInputs } from '../../src/modules/onboarding/derive.js';

export const emptyFacts = (over: Partial<RepoFacts> = {}): RepoFacts => ({
  hasClone: true,
  structure: [],
  packageRoots: [],
  manifests: [],
  manifestsTotal: 0,
  lockfiles: [],
  envKeys: [],
  compose: null,
  makefile: null,
  ci: [],
  readmeHead: null,
  keyFiles: [],
  bytesRead: 0,
  listing: { entries: 0, truncated: false },
  truncated: false,
  ...over,
});

export const emptyGraph = (over: Partial<GraphFacts> = {}): GraphFacts => ({
  ranked: [],
  chains: [],
  moduleGraph: { nodes: [], edges: [], truncated: false },
  ...over,
});

export const indexState = (over: Partial<IndexState> = {}): IndexState => ({
  repoId: 'r1',
  status: 'full',
  filesIndexed: 10,
  filesSkipped: 0,
  durationMs: 1,
  lastIndexedSha: 'abc123',
  indexerVersion: 3,
  updatedAt: new Date('2026-01-01'),
  ...over,
});

export const synthState = (): IndexState =>
  indexState({ status: 'degraded', filesIndexed: 0, lastIndexedSha: '', reason: 'no_data', degraded: true, degradedReason: 'no_data' });

export const ranked = (path: string, score: number, inDegree = 0) => ({ path, pagerank: score, hotness: 0, score, inDegree });

export const inputs = (over: Partial<TourInputs> = {}): TourInputs => ({
  repo: { fullName: 'acme/app', defaultBranch: 'main' },
  state: indexState(),
  flagOn: true,
  facts: emptyFacts(),
  graph: emptyGraph(),
  endpoints: [],
  ...over,
});
