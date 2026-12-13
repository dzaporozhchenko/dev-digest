import type { ContextDocType } from '@devdigest/shared';
import { normalizeRepoPath } from '../../platform/repo-path.js';
import { TYPE_DIRS } from './constants.js';

/**
 * Pure helpers for the Project Context Folder: glob matching, document
 * classification, path validation and the attachment merge used by a run.
 * No I/O.
 */

/**
 * Compile a repo-relative glob into an anchored RegExp. Supports `**` (any
 * number of path segments, including none), `*` (within one segment), `?`
 * (one char) and `{a,b}` alternation (may nest). Everything else is literal.
 */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  let i = 0;
  let depth = 0;
  while (i < glob.length) {
    const ch = glob[i]!;
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        const atStart = i === 0 || glob[i - 1] === '/';
        const next = glob[i + 2];
        if (atStart && next === '/') {
          re += '(?:[^/]+/)*'; // `**/` → zero or more whole segments
          i += 3;
          continue;
        }
        if (atStart && next === undefined) {
          re += '.*'; // trailing `**` → everything below
          i += 2;
          continue;
        }
        re += '[^/]*'; // `**` glued to other chars behaves like `*`
        i += 2;
        continue;
      }
      re += '[^/]*';
    } else if (ch === '?') {
      re += '[^/]';
    } else if (ch === '{') {
      depth++;
      re += '(?:';
    } else if (ch === '}' && depth > 0) {
      depth--;
      re += ')';
    } else if (ch === ',' && depth > 0) {
      re += '|';
    } else {
      re += ch.replace(/[.+^$()|[\]\\]/g, '\\$&');
    }
    i++;
  }
  return new RegExp(`^${re}$`);
}

/** A matcher for a list of globs: true when any glob matches the path. */
export function globMatcher(globs: string[]): (path: string) => boolean {
  const res = globs.map(globToRegExp);
  return (path) => res.some((r) => r.test(path));
}

/** Document type = the nearest (deepest) `specs`/`docs`/`insights` ancestor dir. */
export function docTypeFor(path: string): ContextDocType {
  const dirs = path.split('/').slice(0, -1).reverse();
  for (const d of dirs) {
    const lower = d.toLowerCase();
    const hit = TYPE_DIRS.find((t) => t === lower);
    if (hit) return hit;
  }
  return 'other';
}

/** `docs/adr/0001.md` → `{ name: '0001.md', dir: 'docs/adr/' }`. */
export function splitPath(path: string): { name: string; dir: string } {
  const idx = path.lastIndexOf('/');
  return idx < 0 ? { name: path, dir: '' } : { name: path.slice(idx + 1), dir: path.slice(0, idx + 1) };
}

/**
 * A stored/requested document path is acceptable only when it is a safe
 * repo-relative path (no `..`, no `.git`, not absolute), ends in `.md`, and
 * lies under the configured context roots. Returns the normalized path or null.
 */
export function acceptDocPath(raw: string, inRoots: (p: string) => boolean): string | null {
  const p = normalizeRepoPath(raw);
  if (!p || !/\.md$/i.test(p)) return null;
  return inRoots(p) ? p : null;
}

/** One document a run should read, with who attached it. */
export interface DocAttachment {
  path: string;
  /** `agent` or `skill:<name>`. */
  via: string;
}

/**
 * Merge the agent's own documents with those inherited from its active skills
 * (in skill order). The agent's list comes first; a path attached twice keeps
 * its first position and attribution.
 */
export function mergeAttachments(
  agentDocs: readonly string[],
  skills: readonly { name: string; contextDocs: readonly string[] }[],
): DocAttachment[] {
  const seen = new Set<string>();
  const out: DocAttachment[] = [];
  const add = (path: string, via: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    out.push({ path, via });
  };
  for (const p of agentDocs) add(p, 'agent');
  for (const s of skills) for (const p of s.contextDocs) add(p, `skill:${s.name}`);
  return out;
}

/**
 * Cut `text` so it costs at most `budget` tokens, using the measured
 * chars-per-token ratio of the whole text (one tokenizer call, no loop).
 */
export function truncateToTokens(text: string, tokens: number, budget: number): string {
  if (tokens <= budget) return text;
  const keep = Math.max(0, Math.floor((text.length * budget) / Math.max(tokens, 1)));
  return `${text.slice(0, keep)}\n\n[… truncated to fit the project-context budget]`;
}
