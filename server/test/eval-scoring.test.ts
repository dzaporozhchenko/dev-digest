import { describe, it, expect } from 'vitest';
import type { EvalExpectation, Finding } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { aggregateRun, datasetVersion, normalizePath, overlaps, scoreCase } from '../src/modules/eval/scoring.js';

const exp = (kind: EvalExpectation['kind'], file: string, s: number, e: number): EvalExpectation => ({
  kind, file, start_line: s, end_line: e,
});
const fnd = (file: string, s: number, e: number, title = 't'): Finding =>
  ({ id: `${file}:${s}`, file, start_line: s, end_line: e, title }) as Finding;
const snap = (expectations: EvalExpectation[], diff = 'd') => ({
  case_id: 'c1', name: 'n', input_diff: diff, input_meta: { title: 't', body: null }, expectations,
});

describe('overlaps', () => {
  it.each([
    ['a/x.ts', 'x.ts', 1, 3, 3, 5, true], // touching ranges overlap (inclusive)
    ['x.ts', 'x.ts', 1, 3, 4, 5, false], // adjacent ranges do not
    ['x.ts', 'y.ts', 1, 3, 1, 3, false], // other file
    ['./x.ts', 'b/x.ts', 2, 2, 1, 9, true], // prefixes stripped
    ['X.ts', 'x.ts', 1, 1, 1, 1, false], // case-sensitive
  ])('%s vs %s', (fa, fb, s1, e1, s2, e2, want) => {
    // overlap = same normalized file + inclusive range intersection
    expect(overlaps({ file: fa, start_line: s1, end_line: e1 }, { file: fb, start_line: s2, end_line: e2 })).toBe(want);
  });
  it('normalizePath strips only leading prefixes', () => {
    // inner "a/" segments must survive
    expect(normalizePath('a/src/a/x.ts')).toBe('src/a/x.ts');
  });
});

describe('scoreCase / aggregateRun (no LLM)', () => {
  it('never calls a provider', () => {
    // scoring is pure code: a provider that throws on any call is never touched
    const llm = new MockLLMProvider('openai', {});
    llm.structured = (() => { throw new Error('LLM called'); }) as never;
    llm.chat = (() => { throw new Error('LLM called'); }) as never;
    expect(() => scoreCase(snap([exp('must_find', 'x.ts', 1, 2)]), { kept: [fnd('x.ts', 1, 1)], dropped: [] })).not.toThrow();
  });

  it('matches must_find one-to-one', () => {
    const r = scoreCase(snap([exp('must_find', 'x.ts', 1, 5), exp('must_find', 'x.ts', 3, 8)]), {
      kept: [fnd('x.ts', 3, 4)], dropped: [],
    });
    // one finding overlapping two must_find satisfies only one
    expect(r.matched_must_find).toHaveLength(1);
    expect(r.missed_must_find).toHaveLength(1);
    // a case with a missed must_find fails
    expect(r.status).toBe('fail');
    const a = aggregateRun([r]);
    // recall is 1/2
    expect(a.recall).toBe(0.5);
  });

  it('counts false positives once per finding and unlabeled separately', () => {
    const r = scoreCase(snap([exp('must_find', 'x.ts', 1, 1), exp('must_not_flag', 'x.ts', 10, 20), exp('must_not_flag', 'x.ts', 15, 30)]), {
      kept: [fnd('x.ts', 1, 1), fnd('x.ts', 16, 17), fnd('y.ts', 1, 1)], dropped: [{}],
    });
    // hitting a must_not_flag fails the case, and the finding hitting two labels is still one FP
    expect(r.status).toBe('fail');
    expect(r.violated_must_not_flag).toHaveLength(2);
    const a = aggregateRun([r]);
    // precision = TP/(TP+FP) = 1/2; the unlabeled finding does not lower it
    expect(a.precision).toBe(0.5);
    // the finding matching no expectation is unlabeled
    expect(r.unlabeled_findings).toBe(1);
    // citation rate = grounded / raw = 3/4, invalid = 1
    expect(a.citation_rate).toBe(0.75);
    expect(a.invalid_citations).toBe(1);
  });

  it('passes a satisfied case; metrics are n/a when denominators are 0; identical on rescoring', () => {
    const s = snap([exp('must_not_flag', 'x.ts', 1, 5)]);
    const r = scoreCase(s, { kept: [], dropped: [] });
    // no must_find violated or missed → pass
    expect(r.status).toBe('pass');
    const a = aggregateRun([r]);
    // zero must_find / zero TP+FP / zero raw → not available
    expect([a.recall, a.precision, a.citation_rate]).toEqual([null, null, null]);
    // pass count only over completed cases
    expect(a.passed).toBe(1);
    // scoring twice yields identical metrics
    expect(aggregateRun([scoreCase(s, { kept: [], dropped: [] })])).toEqual(a);
  });

  it('excludes errored cases and nulls cost if any completed case has null cost', () => {
    const ok = scoreCase(snap([exp('must_find', 'x.ts', 1, 1)]), { kept: [fnd('x.ts', 1, 1)], dropped: [], cost_usd: 0.5 });
    const err = { ...ok, status: 'error' as const, error: 'boom', cost_usd: null };
    const a = aggregateRun([ok, err]);
    // errored cases are not completed and do not poison cost
    expect([a.cases_total, a.cases_completed, a.cases_errored, a.cost_usd]).toEqual([2, 1, 1, 0.5]);
    // a completed case with unknown cost makes the run cost unknown
    expect(aggregateRun([{ ...ok, cost_usd: null }]).cost_usd).toBeNull();
  });
});

describe('datasetVersion', () => {
  const c = (diff: string, e = exp('must_find', 'x.ts', 1, 2)) => ({ input_diff: diff, input_meta: { title: 't', body: null }, expectations: [e] });
  it('is order-independent, 12 hex, and content-sensitive', () => {
    const a = c('d1'), b = c('d2');
    // reordering cases keeps the version
    expect(datasetVersion([a, b])).toBe(datasetVersion([b, a]));
    expect(datasetVersion([a, b])).toMatch(/^[0-9a-f]{12}$/);
    // editing the diff or an expectation line changes it
    expect(datasetVersion([c('d1x'), b])).not.toBe(datasetVersion([a, b]));
    expect(datasetVersion([c('d1', exp('must_find', 'x.ts', 1, 3)), b])).not.toBe(datasetVersion([a, b]));
    // display-only note does not change it
    expect(datasetVersion([c('d1', { ...exp('must_find', 'x.ts', 1, 2), note: 'hi' }), b])).toBe(datasetVersion([a, b]));
  });
});
