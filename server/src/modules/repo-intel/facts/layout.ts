import { lstat as fsLstat, readdir as fsReaddir } from 'node:fs/promises';
import type { StructureEntry } from '../types.js';
import {
  CI_DIR,
  COMPOSE_NAMES,
  ENV_EXAMPLE_NAMES,
  EXCLUDED_DIRS,
  GRADLE_PREFIX,
  LISTING_BUDGET_MS,
  LISTING_MAX_DEPTH,
  LISTING_MAX_ENTRIES,
  LOCKFILE_NAMES,
  MAKEFILE_NAME,
  MANIFEST_NAMES,
  STRUCTURE_MAX_ENTRIES,
} from './constants.js';

export interface LayoutCandidates {
  manifests: string[];
  lockfiles: string[];
  readme: string[];
  envExample: string[];
  compose: string[];
  makefile: string[];
  ci: string[];
}

export interface Layout {
  structure: StructureEntry[];
  structureTotal: number;
  /** `top/second` dirs, only for tops that contain several packages. */
  packageRoots: string[];
  candidates: LayoutCandidates;
  listing: { entries: number; truncated: boolean };
}

export interface ListerFs {
  readdir(path: string): Promise<Array<{ name: string; isDirectory: boolean; isSymbolicLink: boolean }>>;
}

const defaultFs: ListerFs = {
  async readdir(path) {
    const names = await fsReaddir(path);
    const out: Array<{ name: string; isDirectory: boolean; isSymbolicLink: boolean }> = [];
    for (const name of names) {
      try {
        const st = await fsLstat(`${path}/${name}`);
        out.push({ name, isDirectory: st.isDirectory(), isSymbolicLink: st.isSymbolicLink() });
      } catch {
        // vanished mid-walk — skip
      }
    }
    return out;
  },
};

const README_RE = /^readme(\.(md|markdown|txt|rst))?$/i;
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function emptyCandidates(): LayoutCandidates {
  return { manifests: [], lockfiles: [], readme: [], envExample: [], compose: [], makefile: [], ci: [] };
}

function classify(rel: string, c: LayoutCandidates): void {
  const i = rel.lastIndexOf('/');
  const dir = i === -1 ? '' : rel.slice(0, i);
  const base = i === -1 ? rel : rel.slice(i + 1);
  if (base in MANIFEST_NAMES || base.startsWith(GRADLE_PREFIX)) c.manifests.push(rel);
  if ((LOCKFILE_NAMES as readonly string[]).includes(base)) c.lockfiles.push(rel);
  if (dir === '') {
    if (README_RE.test(base)) c.readme.push(rel);
    if ((ENV_EXAMPLE_NAMES as readonly string[]).includes(base)) c.envExample.push(rel);
    if ((COMPOSE_NAMES as readonly string[]).includes(base)) c.compose.push(rel);
    if (base === MAKEFILE_NAME) c.makefile.push(rel);
  }
  if (dir === CI_DIR && /\.ya?ml$/i.test(base)) c.ci.push(rel);
}

/**
 * Structure (D13): top-level dirs with file counts; depth 2 only for detected
 * package roots; <= STRUCTURE_MAX_ENTRIES (by files DESC, path ASC).
 */
export function structureFromPaths(
  filePaths: string[],
  packageRoots: string[],
  max = STRUCTURE_MAX_ENTRIES,
): { structure: StructureEntry[]; total: number } {
  const counts = new Map<string, number>();
  const bump = (k: string) => counts.set(k, (counts.get(k) ?? 0) + 1);
  for (const p of filePaths) {
    const parts = p.split('/');
    if (parts.length < 2) continue;
    bump(parts[0] as string);
    if (parts.length >= 3) {
      const two = `${parts[0]}/${parts[1]}`;
      if (packageRoots.includes(two)) bump(two);
    }
  }
  const all = [...counts.entries()]
    .map(([path, files]) => ({ path, files }))
    .sort((a, b) => b.files - a.files || byName(a.path, b.path));
  return { structure: all.slice(0, max), total: all.length };
}

/** Package roots from manifest locations: `top/second` where `top` holds >= 2. */
export function packageRootsFrom(manifestPaths: string[]): string[] {
  const byTop = new Map<string, Set<string>>();
  for (const p of manifestPaths) {
    const parts = p.split('/');
    if (parts.length !== 3) continue; // top/second/<manifest>
    const top = parts[0] as string;
    const set = byTop.get(top) ?? new Set<string>();
    set.add(`${top}/${parts[1]}`);
    byTop.set(top, set);
  }
  const roots: string[] = [];
  for (const set of byTop.values()) if (set.size >= 2) roots.push(...set);
  return roots.sort(byName);
}

/**
 * Bounded breadth-first listing of a clone: NAMES ONLY, file contents are
 * never read. Symlinked directories/files are not followed (lstat), excluded
 * dirs skipped. Any limit (depth/entries/time) sets `listing.truncated`.
 */
export async function listLayout(
  root: string,
  opts: { fs?: ListerFs; now?: () => number; maxDepth?: number; maxEntries?: number; budgetMs?: number } = {},
): Promise<Layout> {
  const fs = opts.fs ?? defaultFs;
  const now = opts.now ?? Date.now;
  const maxDepth = opts.maxDepth ?? LISTING_MAX_DEPTH;
  const maxEntries = opts.maxEntries ?? LISTING_MAX_ENTRIES;
  const budgetMs = opts.budgetMs ?? LISTING_BUDGET_MS;
  const started = now();

  const files: string[] = [];
  const candidates = emptyCandidates();
  let entries = 0;
  let truncated = false;
  let level: string[] = [''];

  outer: for (let depth = 0; level.length > 0; depth += 1) {
    const next: string[] = [];
    for (const dirRel of level.sort(byName)) {
      if (now() - started > budgetMs) {
        truncated = true;
        break outer;
      }
      let list: Awaited<ReturnType<ListerFs['readdir']>>;
      try {
        list = await fs.readdir(dirRel ? `${root}/${dirRel}` : root);
      } catch {
        continue;
      }
      list.sort((a, b) => byName(a.name, b.name));
      for (const ent of list) {
        if (ent.isSymbolicLink) continue;
        entries += 1;
        if (entries > maxEntries) {
          truncated = true;
          break outer;
        }
        const rel = dirRel ? `${dirRel}/${ent.name}` : ent.name;
        if (ent.isDirectory) {
          if ((EXCLUDED_DIRS as readonly string[]).includes(ent.name)) continue;
          if (depth + 1 >= maxDepth) {
            truncated = true; // exists below the depth limit, not listed
            continue;
          }
          next.push(rel);
        } else {
          files.push(rel);
          classify(rel, candidates);
        }
      }
    }
    level = next;
  }

  for (const k of Object.keys(candidates) as Array<keyof LayoutCandidates>) {
    candidates[k].sort(byName);
  }
  const packageRoots = packageRootsFrom(candidates.manifests);
  const { structure, total } = structureFromPaths(files, packageRoots);
  return {
    structure,
    structureTotal: total,
    packageRoots,
    candidates,
    listing: { entries: Math.min(entries, maxEntries), truncated },
  };
}
