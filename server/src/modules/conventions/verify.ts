import type { ConventionExtractionItem } from '@devdigest/shared';
import { MAX_SNIPPET_LINES, MIN_SNIPPET_CHARS } from './constants.js';

/**
 * Evidence check — pure code, no model. A candidate survives only when its
 * `evidence_path` is one of the files we actually sent to the model AND its
 * `evidence_snippet` occurs in that file (whitespace-insensitive per line).
 * Everything else is dropped before anything is written to the DB.
 */

export interface VerifiedCandidate {
  rule: string;
  evidencePath: string;
  /** The snippet as it appears in the real file (not the model's copy). */
  evidenceSnippet: string;
  lineStart: number;
  lineEnd: number;
  confidence: number;
}

export type DropReason = 'unknown_file' | 'snippet_too_short' | 'snippet_not_found' | 'empty_rule';

export interface VerifyResult {
  kept: VerifiedCandidate[];
  dropped: { candidate: ConventionExtractionItem; reason: DropReason }[];
}

/** Collapse runs of whitespace and trim — the comparison key for one line. */
export function normalizeLine(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

/** Strip a leading "./" or "/" and a trailing ":12-30" line suffix the model may add. */
export function normalizeEvidencePath(path: string): string {
  return path
    .trim()
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/:\d+(-\d+)?$/, '');
}

/**
 * Find `snippet` in `content`, comparing line by line after normalizing
 * whitespace and ignoring blank lines. Returns the 1-based line range in the
 * real file, or null.
 */
export function locateSnippet(
  content: string,
  snippet: string,
): { lineStart: number; lineEnd: number } | null {
  const needle = snippet.split(/\r?\n/).map(normalizeLine).filter((l) => l.length > 0);
  if (needle.length === 0) return null;
  const hay = content
    .split(/\r?\n/)
    .map((text, i) => ({ text: normalizeLine(text), line: i + 1 }))
    .filter((l) => l.text.length > 0);

  // Single-line snippet: allow it to be a fragment of one line.
  if (needle.length === 1) {
    const hit = hay.find((l) => l.text.includes(needle[0]!));
    return hit ? { lineStart: hit.line, lineEnd: hit.line } : null;
  }
  // Multi-line: first/last line may be fragments, inner lines must match whole.
  const last = needle.length - 1;
  for (let i = 0; i + needle.length <= hay.length; i++) {
    let ok = true;
    for (let j = 0; j <= last && ok; j++) {
      const h = hay[i + j]!.text;
      const n = needle[j]!;
      ok = j === 0 ? h.endsWith(n) : j === last ? h.startsWith(n) : h === n;
    }
    if (ok) return { lineStart: hay[i]!.line, lineEnd: hay[i + last]!.line };
  }
  return null;
}

function nonWhitespaceLength(s: string): number {
  return s.replace(/\s+/g, '').length;
}

export function verifyCandidates(
  candidates: ConventionExtractionItem[],
  files: ReadonlyMap<string, string>,
): VerifyResult {
  const kept: VerifiedCandidate[] = [];
  const dropped: VerifyResult['dropped'] = [];
  for (const c of candidates) {
    const rule = c.rule.trim();
    if (!rule) {
      dropped.push({ candidate: c, reason: 'empty_rule' });
      continue;
    }
    const path = normalizeEvidencePath(c.evidence_path);
    const content = files.get(path);
    if (content === undefined) {
      dropped.push({ candidate: c, reason: 'unknown_file' });
      continue;
    }
    if (nonWhitespaceLength(c.evidence_snippet) < MIN_SNIPPET_CHARS) {
      dropped.push({ candidate: c, reason: 'snippet_too_short' });
      continue;
    }
    const range = locateSnippet(content, c.evidence_snippet);
    if (!range) {
      dropped.push({ candidate: c, reason: 'snippet_not_found' });
      continue;
    }
    const lineEnd = Math.min(range.lineEnd, range.lineStart + MAX_SNIPPET_LINES - 1);
    const realSnippet = content
      .split(/\r?\n/)
      .slice(range.lineStart - 1, lineEnd)
      .join('\n');
    kept.push({
      rule,
      evidencePath: path,
      evidenceSnippet: realSnippet,
      lineStart: range.lineStart,
      lineEnd,
      confidence: Math.min(1, Math.max(0, c.confidence)),
    });
  }
  return { kept, dropped };
}
