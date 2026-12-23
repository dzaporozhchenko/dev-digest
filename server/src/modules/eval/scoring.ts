import { createHash } from 'node:crypto';
import type { EvalCaseResult, EvalExpectation, Finding } from '@devdigest/shared';

/** Pure, deterministic scoring — no I/O, no LLM (AC-25). */

export type SnapshotCase = Pick<
  EvalCaseResult['case_snapshot'] & { case_id: string },
  'case_id' | 'name' | 'input_diff' | 'input_meta' | 'expectations'
>;

export interface CaseOutcome {
  kept: Finding[];
  dropped: unknown[];
  duration_ms?: number;
  cost_usd?: number | null;
}

/** Strip leading `a/`, `b/`, `./` (case-sensitive). */
export function normalizePath(p: string): string {
  return p.replace(/^(?:\.\/|a\/|b\/)+/, '');
}

type Range = { file: string; start_line: number; end_line: number };

/** Same file after normalization and inclusive line ranges overlap (AC-26). */
export function overlaps(a: Range, b: Range): boolean {
  return (
    normalizePath(a.file) === normalizePath(b.file) &&
    a.start_line <= b.end_line &&
    a.end_line >= b.start_line
  );
}

export function scoreCase(snap: SnapshotCase, outcome: CaseOutcome): EvalCaseResult {
  const { kept, dropped } = outcome;
  const mustFind = snap.expectations.filter((e) => e.kind === 'must_find');
  const mustNot = snap.expectations.filter((e) => e.kind === 'must_not_flag');

  // one-to-one: each grounded finding satisfies at most one must_find
  const used = new Set<number>();
  const matched: EvalExpectation[] = [];
  const missed: EvalExpectation[] = [];
  for (const exp of mustFind) {
    const i = kept.findIndex((f, idx) => !used.has(idx) && overlaps(f, exp));
    if (i >= 0) {
      used.add(i);
      matched.push(exp);
    } else missed.push(exp);
  }
  const violated = mustNot.filter((exp) => kept.some((f) => overlaps(f, exp)));
  const unlabeled = kept.filter((f) => !snap.expectations.some((e) => overlaps(f, e))).length;

  return {
    case_id: snap.case_id,
    case_snapshot: {
      name: snap.name,
      input_diff: snap.input_diff,
      input_meta: snap.input_meta,
      expectations: snap.expectations,
    },
    status: missed.length === 0 && violated.length === 0 ? 'pass' : 'fail',
    error: null,
    matched_must_find: matched,
    missed_must_find: missed,
    violated_must_not_flag: violated,
    raw_findings: kept.length + dropped.length,
    grounded_findings: kept.length,
    invalid_citations: dropped.length,
    unlabeled_findings: unlabeled,
    findings: kept,
    duration_ms: outcome.duration_ms ?? 0,
    cost_usd: outcome.cost_usd ?? null,
  };
}

const ratio = (n: number, d: number) => (d === 0 ? null : n / d);

export function aggregateRun(results: EvalCaseResult[]) {
  const done = results.filter((r) => r.status !== 'error');
  const sum = (f: (r: EvalCaseResult) => number) => done.reduce((s, r) => s + f(r), 0);
  const total = sum((r) => r.case_snapshot.expectations.filter((e) => e.kind === 'must_find').length);
  const tp = sum((r) => r.matched_must_find.length);
  // each finding counted once as FP, even if it hits several must_not_flag
  const fp = sum(
    (r) =>
      r.findings.filter((f) =>
        r.case_snapshot.expectations.some((e) => e.kind === 'must_not_flag' && overlaps(f, e)),
      ).length,
  );
  const raw = sum((r) => r.raw_findings);
  return {
    cases_total: results.length,
    cases_completed: done.length,
    cases_errored: results.length - done.length,
    recall: ratio(tp, total),
    precision: ratio(tp, tp + fp),
    citation_rate: ratio(sum((r) => r.grounded_findings), raw),
    invalid_citations: sum((r) => r.invalid_citations),
    unlabeled_findings: sum((r) => r.unlabeled_findings),
    passed: done.filter((r) => r.status === 'pass').length,
    cost_usd:
      done.length === 0 || done.some((r) => r.cost_usd === null)
        ? null
        : sum((r) => r.cost_usd ?? 0),
  };
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Order/name-independent hash of scoring-relevant case content (AC-17). */
export function datasetVersion(
  cases: Pick<SnapshotCase, 'input_diff' | 'input_meta' | 'expectations'>[],
): string {
  const hashes = cases.map((c) =>
    sha(
      JSON.stringify([
        c.input_diff,
        c.input_meta.title,
        c.input_meta.body,
        c.expectations
          .map((e) => [e.kind, normalizePath(e.file), e.start_line, e.end_line])
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      ]),
    ),
  );
  return sha(hashes.sort().join('\n')).slice(0, 12);
}
