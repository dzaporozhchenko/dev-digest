import { describe, it, expect } from 'vitest';
import { parseWithRepair } from '@devdigest/reviewer-core';
import { PrBriefModelOutput } from '../src/modules/brief/model-output.js';

const risk = (kind: unknown) => ({
  ...(kind === undefined ? {} : { kind }), title: 't', explanation: 'e', severity: 'low',
  file_refs: [{ file: 'a.ts', start_line: null, end_line: null }],
});
const raw = (kind: unknown) => JSON.stringify({ summary: 's', risks: [risk(kind)], review_focus: [] });

describe('brief model output', () => {
  it('AC-20: unknown string kind -> other', () => {
    const r = parseWithRepair(PrBriefModelOutput, raw('weird'));
    expect(r.ok && r.data.risks[0]!.kind).toBe('other');
  });
  it('AC-20: known kind kept', () => {
    const r = parseWithRepair(PrBriefModelOutput, raw('security'));
    expect(r.ok && r.data.risks[0]!.kind).toBe('security');
  });
  it('AC-20: missing or non-string kind is invalid', () => {
    expect(parseWithRepair(PrBriefModelOutput, raw(undefined)).ok).toBe(false);
    expect(parseWithRepair(PrBriefModelOutput, raw(7)).ok).toBe(false);
  });
  it('AC-20: wrong summary type is invalid', () => {
    expect(parseWithRepair(PrBriefModelOutput, '{"summary":1}').ok).toBe(false);
  });
});
