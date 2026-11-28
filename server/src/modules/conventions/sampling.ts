import { readContainedFile } from '../../platform/contained-read.js';
import type { RepoIntel } from '../repo-intel/types.js';
import {
  CONFIG_FILES,
  SAMPLE_FILE_COUNT,
  SAMPLE_MAX_FILE_BYTES,
  SAMPLE_MAX_FILE_CHARS,
  SAMPLE_TOTAL_CHARS,
} from './constants.js';

/**
 * Build the model input with code only — no model call. Repo-root config files
 * (eslint / tsconfig / prettier / …) plus the top ranked source files from
 * repo-intel. Every read is containment-checked: the clone is untrusted.
 */

export interface SampleFile {
  path: string;
  kind: 'config' | 'source';
  /** Full file content — the evidence check runs against this. */
  content: string;
  /** What the model sees (head of the file, within the budget). */
  excerpt: string;
}

export async function collectSamples(
  repoIntel: RepoIntel,
  repoId: string,
  clonePath: string,
): Promise<SampleFile[]> {
  const ranked = await repoIntel.getConventionSamples(repoId, SAMPLE_FILE_COUNT);
  const wanted: { path: string; kind: SampleFile['kind'] }[] = [
    ...CONFIG_FILES.map((path) => ({ path, kind: 'config' as const })),
    ...ranked.map((path) => ({ path, kind: 'source' as const })),
  ];

  const out: SampleFile[] = [];
  const seen = new Set<string>();
  let budget = SAMPLE_TOTAL_CHARS;
  for (const w of wanted) {
    if (seen.has(w.path) || budget <= 0) continue;
    seen.add(w.path);
    const content = await readContainedFile(clonePath, w.path, { maxBytes: SAMPLE_MAX_FILE_BYTES });
    if (content === null || content.trim() === '') continue;
    const excerpt = content.slice(0, Math.min(SAMPLE_MAX_FILE_CHARS, budget));
    budget -= excerpt.length;
    out.push({ path: w.path, kind: w.kind, content, excerpt });
  }
  return out;
}

/** True when at least one ranked source file made it in (configs alone are not enough). */
export function hasSourceSamples(samples: SampleFile[]): boolean {
  return samples.some((s) => s.kind === 'source');
}
