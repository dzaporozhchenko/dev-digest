import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readContainedFile } from '../../platform/contained-read.js';
import {
  MAX_CONTEXT_DOCS_LISTED,
  MAX_CONTEXT_DOC_BYTES,
  MAX_SCAN_DEPTH,
  MAX_SCAN_ENTRIES,
  SKIPPED_DIRS,
} from './constants.js';

/**
 * Project Context reader — the only code that touches the checkout's file
 * system for this feature. A clone is untrusted input, so:
 *  - the walk never follows symlinks (dirent type, not stat) and skips VCS /
 *    dependency / build dirs;
 *  - every file read goes through `readContainedFile` (realpath containment,
 *    regular file, size cap).
 */

export interface ScanResult {
  /** Matching repo-relative paths, sorted. */
  paths: string[];
  /** True when the walk stopped at a cap (doc count, entry count). */
  truncated: boolean;
}

/** Recursively collect repo-relative `.md` paths under `root` that `match` accepts. */
export async function scanMarkdown(root: string, match: (rel: string) => boolean): Promise<ScanResult> {
  const paths: string[] = [];
  let visited = 0;
  let truncated = false;

  const walk = async (absDir: string, relDir: string, depth: number): Promise<void> => {
    if (truncated || depth > MAX_SCAN_DEPTH) return;
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch {
      return; // unreadable dir → skip
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (++visited > MAX_SCAN_ENTRIES) {
        truncated = true;
        return;
      }
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIPPED_DIRS.has(e.name)) continue;
        await walk(join(absDir, e.name), rel, depth + 1);
        if (truncated) return;
      } else if (e.isFile() && /\.md$/i.test(e.name) && match(rel)) {
        paths.push(rel);
        if (paths.length >= MAX_CONTEXT_DOCS_LISTED) {
          truncated = true;
          return;
        }
      }
      // symlinks, sockets, … are ignored on purpose
    }
  };

  await walk(root, '', 0);
  paths.sort();
  return { paths, truncated };
}

/** Read one document from the checkout (contained, size-capped); null when unreadable. */
export function readDoc(root: string, rel: string): Promise<string | null> {
  return readContainedFile(root, rel, { maxBytes: MAX_CONTEXT_DOC_BYTES });
}
