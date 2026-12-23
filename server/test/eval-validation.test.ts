import { describe, it, expect } from 'vitest';
import type { AgentEvalCaseInput, EvalExpectation } from '@devdigest/shared';
import { MAX_DIFF_BYTES } from '../src/modules/eval/constants.js';
import { trimDiff, validateCaseInput } from '../src/modules/eval/validation.js';

const fileDiff = (p: string, pad = '') =>
  `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -1,1 +1,3 @@\n a\n+b${pad}\n+c\n`;
const exp = (kind: EvalExpectation['kind'], file: string, s: number, e: number): EvalExpectation => ({ kind, file, start_line: s, end_line: e });
const input = (o: Partial<AgentEvalCaseInput> = {}): AgentEvalCaseInput => ({
  name: 'n', input_diff: fileDiff('x.ts'), input_meta: { title: 't', body: null },
  expectations: [exp('must_find', 'x.ts', 2, 2)], ...o,
});
const fail = (i: AgentEvalCaseInput) => {
  try { validateCaseInput(i); } catch (e) { return e as { code: string; statusCode: number; details: { field: string; index?: number } }; }
  throw new Error('expected ValidationError');
};

describe('validateCaseInput', () => {
  it('accepts a valid case', () => {
    // a well-formed case returns the parsed diff
    expect(validateCaseInput(input()).files).toHaveLength(1);
  });
  it.each([
    ['empty name', { name: ' ' }, 'name'],
    ['zero expectations', { expectations: [] }, 'expectations'],
    ['unparsable diff', { input_diff: 'nope' }, 'input_diff'],
    ['oversized diff', { input_diff: fileDiff('x.ts', 'z'.repeat(MAX_DIFF_BYTES)) }, 'input_diff'],
  ])('rejects %s with a field name', (_n, o, field) => {
    const e = fail(input(o));
    // field-level 422 naming the offending input
    expect([e.statusCode, e.details.field]).toEqual([422, field]);
  });
  it('names the out-of-hunk expectation by index', () => {
    const e = fail(input({ expectations: [exp('must_find', 'x.ts', 2, 2), exp('must_find', 'x.ts', 50, 60), ] }));
    // line outside any changed line is rejected with its index
    expect(e.details).toEqual({ field: 'expectations', index: 1 });
    // an expectation on a file absent from the diff is rejected too
    expect(fail(input({ expectations: [exp('must_find', 'other.ts', 2, 2)] })).details.index).toBe(0);
  });
  it('rejects a must_find / must_not_flag overlap', () => {
    const e = fail(input({ expectations: [exp('must_find', 'x.ts', 2, 2), exp('must_not_flag', 'x.ts', 2, 3)] }));
    // contradictory pair is rejected, pointing at the must_not_flag
    expect(e.details).toEqual({ field: 'expectations', index: 1 });
  });
});

describe('trimDiff', () => {
  it('keeps a small diff untouched', () => {
    // under the limit nothing is trimmed
    expect(trimDiff(fileDiff('x.ts'), 'x.ts')).toEqual({ diff: fileDiff('x.ts'), trimmed_to: null });
  });
  it('trims an oversized diff to the finding file', () => {
    const raw = fileDiff('big.ts', 'z'.repeat(MAX_DIFF_BYTES)) + fileDiff('x.ts');
    const r = trimDiff(raw, 'x.ts');
    // only the finding's file remains, and the trim is reported
    expect(r.trimmed_to).toBe('x.ts');
    expect(r.diff).toContain('b/x.ts');
    expect(r.diff).not.toContain('big.ts');
  });
});
