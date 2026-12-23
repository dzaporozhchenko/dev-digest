import { sliceDiff } from '@devdigest/reviewer-core';
import type { AgentEvalCaseInput, Finding, UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { groundFindings } from '../../platform/grounding.js';
import { ValidationError } from '../../platform/errors.js';
import { MAX_DIFF_BYTES } from './constants.js';
import { normalizePath, overlaps } from './scoring.js';

/** Save-time rules AC-11…13. 409 duplicate-name is the service's job. */
export function validateCaseInput(input: AgentEvalCaseInput): UnifiedDiff {
  const bad = (message: string, details: { field: string; index?: number }) => {
    throw new ValidationError(message, details);
  };
  if (!input.name.trim()) bad('Name is required', { field: 'name' });
  if (Buffer.byteLength(input.input_diff) > MAX_DIFF_BYTES)
    bad('Diff is larger than 512 KiB', { field: 'input_diff' });
  const diff = parseUnifiedDiff(input.input_diff);
  if (diff.files.length === 0) bad('Diff contains no files', { field: 'input_diff' });
  if (input.expectations.length === 0)
    bad('At least one expectation is required', { field: 'expectations' });

  // a stub finding per expectation, grounded with the same gate the engine uses
  const stubs = input.expectations.map(
    (e, i) =>
      ({ id: String(i), file: normalizePath(e.file), start_line: e.start_line, end_line: e.end_line }) as Finding,
  );
  const ok = new Set(groundFindings(stubs, diff).kept.map((f) => f.id));
  stubs.forEach((_, i) => {
    if (!ok.has(String(i)))
      bad(`Expectation ${i} is outside the diff`, { field: 'expectations', index: i });
  });

  input.expectations.forEach((a, i) => {
    if (a.kind !== 'must_not_flag') return;
    const j = input.expectations.findIndex((b) => b.kind === 'must_find' && overlaps(a, b));
    if (j >= 0)
      bad(`Expectation ${i} contradicts must_find ${j}`, { field: 'expectations', index: i });
  });
  return diff;
}

/** Oversized diff → only the finding's file (AC-6). */
export function trimDiff(raw: string, file: string): { diff: string; trimmed_to: string | null } {
  if (Buffer.byteLength(raw) <= MAX_DIFF_BYTES) return { diff: raw, trimmed_to: null };
  return { diff: sliceDiff(parseUnifiedDiff(raw), normalizePath(file)), trimmed_to: file };
}
