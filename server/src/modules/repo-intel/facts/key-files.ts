import { readContainedFileHead } from '../../../platform/contained-read.js';
import type { ManifestFact, TextFact } from '../types.js';
import {
  CI_MAX_BYTES,
  CI_MAX_FILES,
  COMPOSE_MAX_BYTES,
  ENV_EXAMPLE_MAX_BYTES,
  KEY_FILES_TOTAL_MAX_BYTES,
  MAKEFILE_MAX_BYTES,
  MANIFEST_MAX_BYTES,
  MANIFESTS_MAX,
  README_MAX_BYTES,
} from './constants.js';
import type { Layout } from './layout.js';
import { envKeysFrom, parseManifest } from './manifests.js';

export type HeadReader = (root: string, rel: string, maxBytes: number) => Promise<string | null>;

export interface KeyFiles {
  manifests: ManifestFact[];
  manifestsTotal: number;
  lockfiles: string[];
  /** Variable NAMES only. */
  envKeys: string[];
  compose: TextFact | null;
  makefile: TextFact | null;
  ci: TextFact[];
  readmeHead: string | null;
  /** Repo-relative paths actually read. */
  keyFiles: string[];
  bytesRead: number;
  truncated: boolean;
}

const depthOf = (p: string) => p.split('/').length;
const isDotEnv = (p: string) => /(^|\/)\.env$/.test(p);

/**
 * Read the D14 allowlist (and nothing else) from a clone. Candidates come from
 * `layout` (names only); contents are read through `reader` (default: contained
 * head-read, so symlinks escaping the clone are skipped). Each file is capped,
 * the total is capped at 64 KB. Lockfiles are presence-only. `.env` is never a
 * candidate; `.env.example` yields key names only.
 */
export async function readKeyFiles(
  root: string,
  layout: Layout,
  reader: HeadReader = readContainedFileHead,
): Promise<KeyFiles> {
  let bytesRead = 0;
  const keyFiles: string[] = [];
  let truncated = false;

  const read = async (rel: string, cap: number): Promise<string | null> => {
    if (isDotEnv(rel)) return null;
    const room = KEY_FILES_TOTAL_MAX_BYTES - bytesRead;
    if (room <= 0) {
      truncated = true;
      return null;
    }
    const text = await reader(root, rel, Math.min(cap, room));
    if (text === null) return null;
    bytesRead += Buffer.byteLength(text, 'utf8');
    keyFiles.push(rel);
    return text;
  };

  const c = layout.candidates;

  const readmeHead = c.readme[0] ? await read(c.readme[0], README_MAX_BYTES) : null;

  const orderedManifests = [...c.manifests].sort(
    (a, b) => depthOf(a) - depthOf(b) || (a < b ? -1 : a > b ? 1 : 0),
  );
  if (orderedManifests.length > MANIFESTS_MAX) truncated = true;
  const manifests: ManifestFact[] = [];
  for (const rel of orderedManifests.slice(0, MANIFESTS_MAX)) {
    const text = await read(rel, MANIFEST_MAX_BYTES);
    if (text === null) continue;
    const m = parseManifest(rel, text);
    if (m) manifests.push(m);
  }

  let envKeys: string[] = [];
  if (c.envExample[0]) {
    const text = await read(c.envExample[0], ENV_EXAMPLE_MAX_BYTES);
    if (text !== null) envKeys = envKeysFrom(text);
  }

  const readText = async (rel: string | undefined, cap: number): Promise<TextFact | null> => {
    if (!rel) return null;
    const text = await read(rel, cap);
    return text === null ? null : { path: rel, text };
  };
  const compose = await readText(c.compose[0], COMPOSE_MAX_BYTES);
  const makefile = await readText(c.makefile[0], MAKEFILE_MAX_BYTES);

  const ci: TextFact[] = [];
  if (c.ci.length > CI_MAX_FILES) truncated = true;
  for (const rel of c.ci.slice(0, CI_MAX_FILES)) {
    const f = await readText(rel, CI_MAX_BYTES);
    if (f) ci.push(f);
  }

  return {
    manifests,
    manifestsTotal: c.manifests.length,
    lockfiles: c.lockfiles.slice(0, 20),
    envKeys,
    compose,
    makefile,
    ci,
    readmeHead,
    keyFiles,
    bytesRead,
    truncated,
  };
}
