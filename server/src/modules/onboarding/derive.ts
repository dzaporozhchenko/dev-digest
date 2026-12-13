/**
 * Pure derivation of everything the tour needs from collected facts (no I/O).
 * The facts alone decide which items exist and in which order (D6); the model
 * only annotates them.
 */
import type { OnboardingReason } from '@devdigest/shared';
import { isJunkPathRooted } from '../repo-intel/facts/junk.js';
import { stackFrom } from '../repo-intel/facts/manifests.js';
import type {
  EndpointFactRow,
  GraphFacts,
  IndexState,
  ModuleGraph,
  RepoFacts,
} from '../repo-intel/types.js';
import {
  CRITICAL_PATHS_MAX,
  READING_PATH_MAX,
  ROUTES_LISTED_MAX,
  RUN_STEPS_MAX,
  SCRIPTS_LISTED_MAX,
} from './constants.js';

export type BuiltFromIndexStatus = 'full' | 'partial' | 'degraded' | 'failed' | 'missing';

export interface TourInputs {
  repo: { fullName: string; defaultBranch: string };
  /** Persisted or synthesised index state; `null` = unreadable (treated as missing). */
  state: IndexState | null;
  flagOn: boolean;
  facts: RepoFacts;
  graph: GraphFacts;
  endpoints: EndpointFactRow[];
}

export interface ReadingItem {
  path: string;
  score: number | null;
  inDegree: number | null;
  why: string;
}
export interface CriticalItem {
  path: string;
  description: string;
}
export interface RunStep {
  command: string;
  source_file: string | null;
}
export interface ScriptFact {
  file: string;
  name: string;
  command: string;
}

export interface DerivedFacts {
  /** Index/clone reasons only (never `llm_*`). */
  indexReasons: OnboardingReason[];
  indexStatus: BuiltFromIndexStatus;
  stack: string[];
  /** Root-manifest description (A7); repo-derived, untrusted. */
  description: string | null;
  reading: { basis: 'import_graph' | 'key_files' | 'none'; items: ReadingItem[] };
  critical: CriticalItem[];
  runSteps: RunStep[];
  diagram: { nodes: Array<{ id: string; label: string; files: number }>; edges: Array<{ from: string; to: string; weight: number }>; truncated: boolean } | null;
  routes: { total: number; listed: EndpointFactRow[] };
  scripts: { total: number; listed: ScriptFact[] };
  structure: Array<{ dir: string; files: number }>;
  keyFiles: string[];
  /** True when any D13 cap (or an upstream collector cap) was hit. */
  truncated: boolean;
  /** Paths the model may reference (AC-24). */
  groundedPaths: Set<string>;
  /** Directories the model may use as a task scope (AC-26). */
  groundedDirs: Set<string>;
}

const isSynthesised = (s: IndexState) => s.degradedReason === 'no_data';

/**
 * D4 (+ m1): `full` -> none; `partial` and persisted `degraded` -> index_partial;
 * `failed` -> index_failed; synthesised no_data / no row -> index_missing; flag
 * off -> index_disabled. `no_clone` is added alongside any of them.
 */
export function indexReasons(
  state: IndexState | null,
  flagOn: boolean,
  hasClone: boolean,
): OnboardingReason[] {
  const out: OnboardingReason[] = [];
  if (!flagOn) out.push('index_disabled');
  else if (!state || isSynthesised(state)) out.push('index_missing');
  else if (state.status === 'partial' || state.status === 'degraded') out.push('index_partial');
  else if (state.status === 'failed') out.push('index_failed');
  if (!hasClone) out.push('no_clone');
  return out;
}

export function builtFromStatus(state: IndexState | null): BuiltFromIndexStatus {
  if (!state || isSynthesised(state)) return 'missing';
  return state.status;
}

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const depth = (p: string) => p.split('/').length;

/** D5/D8. */
export function readingPath(
  graph: GraphFacts,
  keyFiles: string[],
): { basis: 'import_graph' | 'key_files' | 'none'; items: ReadingItem[]; capHit: boolean } {
  if (graph.ranked.length > 0) {
    const items = graph.ranked.slice(0, READING_PATH_MAX).map((r, i) => ({
      path: r.path,
      score: r.score,
      inDegree: r.inDegree,
      why: `Rank #${i + 1} in the import graph; imported by ${r.inDegree} file${r.inDegree === 1 ? '' : 's'}.`,
    }));
    return { basis: 'import_graph', items, capHit: graph.ranked.length > READING_PATH_MAX };
  }
  const weight = (p: string) =>
    /^readme/i.test(base(p)) ? 0 : /^(package\.json|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|Gemfile|composer\.json|build\.gradle)/.test(base(p)) ? 1 : 2;
  const sorted = [...keyFiles].sort((a, b) => weight(a) - weight(b) || depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
  if (sorted.length === 0) return { basis: 'none', items: [], capHit: false };
  const items = sorted.slice(0, READING_PATH_MAX).map((p) => ({
    path: p,
    score: null,
    inDegree: null,
    why: 'Key project file.',
  }));
  return { basis: 'key_files', items, capHit: sorted.length > READING_PATH_MAX };
}

/** D7: chain files first (in order), then top-ranked files; <= 6 distinct. */
export function criticalPaths(
  graph: GraphFacts,
  endpoints: EndpointFactRow[],
): { items: CriticalItem[]; capHit: boolean } {
  const inDeg = new Map(graph.ranked.map((r) => [r.path, r.inDegree]));
  const routeCount = new Map<string, number>();
  for (const e of endpoints) routeCount.set(e.file, (routeCount.get(e.file) ?? 0) + 1);

  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (p: string) => {
    if (seen.has(p) || isJunkPathRooted(p)) return;
    seen.add(p);
    ordered.push(p);
  };
  for (const chain of graph.chains) for (const p of chain) add(p);
  for (const r of graph.ranked) add(r.path);

  const describe = (p: string) => {
    const parts: string[] = [];
    const n = inDeg.get(p) ?? 0;
    if (n > 0) parts.push(`imported by ${n} file${n === 1 ? '' : 's'}`);
    const r = routeCount.get(p) ?? 0;
    if (r > 0) parts.push(`declares ${r} route${r === 1 ? '' : 's'}`);
    return parts.length > 0 ? parts.join(' · ') : 'Part of a top-ranked dependency chain.';
  };
  const items = ordered.slice(0, CRITICAL_PATHS_MAX).map((path) => ({ path, description: describe(path) }));
  return { items, capHit: ordered.length > CRITICAL_PATHS_MAX };
}

const INSTALL: Record<string, { pm: string; cmd: string }> = {
  'pnpm-lock.yaml': { pm: 'pnpm', cmd: 'pnpm install' },
  'package-lock.json': { pm: 'npm', cmd: 'npm install' },
  'yarn.lock': { pm: 'yarn', cmd: 'yarn install' },
  'bun.lockb': { pm: 'bun', cmd: 'bun install' },
  'bun.lock': { pm: 'bun', cmd: 'bun install' },
  'poetry.lock': { pm: 'poetry', cmd: 'poetry install' },
  'uv.lock': { pm: 'uv', cmd: 'uv sync' },
  'Cargo.lock': { pm: 'cargo', cmd: 'cargo build' },
  'go.sum': { pm: 'go', cmd: 'go mod download' },
  'Gemfile.lock': { pm: 'bundle', cmd: 'bundle install' },
  'composer.lock': { pm: 'composer', cmd: 'composer install' },
};
const NODE_PMS = new Set(['pnpm', 'npm', 'yarn', 'bun']);
const SAFE_DIR = /^[\w@.\/-]+$/;

function scriptCommand(pm: string, name: string): string {
  if (pm === 'npm') return name === 'start' || name === 'test' ? `npm ${name}` : `npm run ${name}`;
  if (pm === 'bun') return `bun run ${name}`;
  return `${pm} ${name}`; // pnpm / yarn run scripts directly
}

/** D9: install (lockfile) -> env copy -> compose -> dev/start/test scripts; <= 8. */
export function runSteps(facts: RepoFacts): { steps: RunStep[]; capHit: boolean } {
  const all: RunStep[] = [];
  const lock = [...facts.lockfiles]
    .sort((a, b) => depth(a) - depth(b))
    .find((p) => INSTALL[base(p)] !== undefined);
  const install = lock ? INSTALL[base(lock)] : undefined;
  if (lock && install) all.push({ command: install.cmd, source_file: lock });

  const env = facts.keyFiles.find((p) => /(^|\/)\.env\.(example|sample)$/.test(p));
  if (env && SAFE_DIR.test(env)) {
    const dir = env.includes('/') ? env.slice(0, env.lastIndexOf('/') + 1) : '';
    all.push({ command: `cp ${env} ${dir}.env`, source_file: env });
  }
  if (facts.compose && SAFE_DIR.test(facts.compose.path)) {
    const p = facts.compose.path;
    all.push({
      command: p.includes('/') ? `docker compose -f ${p} up -d` : 'docker compose up -d',
      source_file: p,
    });
  }

  const pm = install && NODE_PMS.has(install.pm) ? install.pm : null;
  if (pm) {
    const manifests = facts.manifests
      .filter((m) => m.ecosystem === 'node')
      .sort((a, b) => depth(a.path) - depth(b.path) || (a.path < b.path ? -1 : 1));
    for (const name of ['dev', 'start', 'test']) {
      for (const m of manifests) {
        if (m.scripts[name] === undefined) continue;
        const dir = m.path.includes('/') ? m.path.slice(0, m.path.lastIndexOf('/')) : '';
        if (dir && !SAFE_DIR.test(dir)) continue;
        const cmd = scriptCommand(pm, name);
        all.push({ command: dir ? `cd ${dir} && ${cmd}` : cmd, source_file: m.path });
      }
    }
  }
  const seen = new Set<string>();
  const uniq = all.filter((s) => (seen.has(s.command) ? false : (seen.add(s.command), true)));
  return { steps: uniq.slice(0, RUN_STEPS_MAX), capHit: uniq.length > RUN_STEPS_MAX };
}

function diagramOf(g: ModuleGraph): DerivedFacts['diagram'] {
  if (g.nodes.length === 0) return null;
  return {
    nodes: g.nodes.map((n) => ({ id: n.id, label: n.id, files: n.files })),
    edges: g.edges.map((e) => ({ from: e.from, to: e.to, weight: e.count })),
    truncated: g.truncated,
  };
}

/** Everything the skeleton, the prompt and the merge need. */
export function summarize(input: TourInputs): DerivedFacts {
  const { facts, graph, endpoints, state, flagOn } = input;
  const reading = readingPath(graph, facts.keyFiles);
  const crit = criticalPaths(graph, endpoints);
  const run = runSteps(facts);

  const allScripts: ScriptFact[] = [];
  for (const m of facts.manifests) {
    for (const [name, command] of Object.entries(m.scripts)) allScripts.push({ file: m.path, name, command });
  }
  const routesTotal = endpoints.length;
  const structure = facts.structure.map((s) => ({ dir: s.path, files: s.files }));

  const groundedPaths = new Set<string>();
  for (const r of graph.ranked) groundedPaths.add(r.path);
  for (const c of graph.chains) for (const p of c) groundedPaths.add(p);
  for (const p of facts.keyFiles) groundedPaths.add(p);
  for (const e of endpoints) groundedPaths.add(e.file);
  for (const i of reading.items) groundedPaths.add(i.path);
  for (const i of crit.items) groundedPaths.add(i.path);
  const groundedDirs = new Set(structure.map((s) => s.dir));

  const rootManifest = [...facts.manifests].sort((a, b) => depth(a.path) - depth(b.path))[0];
  const truncated =
    reading.capHit ||
    crit.capHit ||
    run.capHit ||
    routesTotal > ROUTES_LISTED_MAX ||
    allScripts.length > SCRIPTS_LISTED_MAX ||
    facts.truncated ||
    facts.listing.truncated ||
    facts.manifestsTotal > facts.manifests.length ||
    graph.moduleGraph.truncated;

  return {
    indexReasons: indexReasons(state, flagOn, facts.hasClone),
    indexStatus: builtFromStatus(state),
    stack: stackFrom(facts.manifests),
    description: rootManifest?.description ?? null,
    reading: { basis: reading.basis, items: reading.items },
    critical: crit.items,
    runSteps: run.steps,
    diagram: diagramOf(graph.moduleGraph),
    routes: { total: routesTotal, listed: endpoints.slice(0, ROUTES_LISTED_MAX) },
    scripts: { total: allScripts.length, listed: allScripts.slice(0, SCRIPTS_LISTED_MAX) },
    structure,
    keyFiles: facts.keyFiles,
    truncated,
    groundedPaths,
    groundedDirs,
  };
}
