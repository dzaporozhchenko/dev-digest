import { describe, it, expect } from 'vitest';
import { groundBrief } from '../src/modules/brief/grounding.js';
import type { BriefFileFact, Retained } from '../src/modules/brief/input.js';
import type { PrBriefModelOutput } from '../src/modules/brief/model-output.js';

const files: BriefFileFact[] = [
  { path: 'src/a.ts', role: 'core', additions: 10, deletions: 2, ranges: [[40, 52]] },
  { path: 'src/b.ts', role: 'core', additions: 30, deletions: 0, ranges: [[1, 3], [10, 12]] },
  { path: 'bin.png', role: 'boilerplate', additions: 0, deletions: 0, ranges: [] },
];
const retained: Retained = {
  diff: new Map(files.map((f) => [f.path, f.ranges])),
  blast: new Map([['caller.ts', new Set([5, 9])]]),
};
const ref = (file: string, s: number | null = null, e: number | null = null) => ({ file, start_line: s, end_line: e });
const risk = (refs: ReturnType<typeof ref>[], title = 't') => ({ kind: 'other' as const, title, explanation: 'e', severity: 'low' as const, file_refs: refs });
const out = (o: Partial<PrBriefModelOutput>): PrBriefModelOutput => ({ summary: 's', risks: [], review_focus: [], ...o });

describe('brief grounding', () => {
  it('AC-23/24: invented paths dropped; risk with only invented refs dropped', () => {
    const g = groundBrief(
      out({
        risks: [risk([ref('src/invented.ts')]), risk([ref('src/invented.ts'), ref('src/a.ts')])],
        review_focus: [{ file: 'src/invented.ts', line: 1, reason: 'r' }, { file: './src/a.ts', line: 41, reason: 'r' }],
      }), retained, files);
    expect(JSON.stringify(g)).not.toContain('invented');
    expect(g.risks).toHaveLength(1);
    expect(g.grounding).toMatchObject({ risks_dropped: 1, refs_dropped: 2, focus_dropped: 1 });
    expect(g.review_focus[0]).toMatchObject({ file: 'src/a.ts', line: 41 });
  });
  it('AC-25: lines repaired to nearest valid line; binary gets null; ties go lower', () => {
    const g = groundBrief(
      out({ review_focus: [
        { file: 'src/a.ts', line: 999, reason: 'r' },
        { file: 'bin.png', line: 5, reason: 'r' },
        { file: 'src/b.ts', line: 7, reason: 'r' }, // 3 and 10: dist 4 vs 3 -> 10
        { file: 'src/b.ts', line: 6.5 as never, reason: 'r' },
      ] }), retained, files);
    expect(g.review_focus.map((f) => f.line)).toEqual([52, null, 10, 3]);
    expect(g.grounding.lines_repaired).toBe(4);
  });
  it('AC-5/AC-25: a focus item without a line gets the first valid line; no-line file stays null', () => {
    const g = groundBrief(
      out({ review_focus: [
        { file: 'src/b.ts', line: null, reason: 'r' },
        { file: 'caller.ts', line: null, reason: 'r' },
        { file: 'bin.png', line: null, reason: 'r' },
      ] }), retained, files);
    expect(g.review_focus.map((f) => f.line)).toEqual([1, 5, null]);
    expect(g.grounding.lines_repaired).toBe(2);
  });
  it('AC-25: blast-only file lines repair to caller lines; diff takes priority', () => {
    const g = groundBrief(out({ review_focus: [{ file: 'caller.ts', line: 8, reason: 'r' }] }), retained, files);
    expect(g.review_focus[0]!.line).toBe(9);
  });
  it('AC-26: canonical ref format; reversed/clamped ranges; dedup; cap 5', () => {
    const g = groundBrief(
      out({ risks: [risk([
        ref('src/a.ts', 18, 12), ref('src/a.ts', 41, 45), ref('src/a.ts', 41, 999), ref('src/a.ts', 41, 45),
        ref('src/b.ts'), ref('src/b.ts', 1, 3), ref('caller.ts', 5, 9), ref('caller.ts', 5, 6),
      ])] }), retained, files);
    const refs = g.risks[0]!.file_refs;
    expect(refs).toEqual(['src/a.ts:40', 'src/a.ts:41-45', 'src/a.ts:41-52', 'src/b.ts', 'src/b.ts:1-3']);
    const re = /^[^:]+(:\d+(-\d+)?)?$/;
    for (const r of refs) expect(r).toMatch(re);
    const g2 = groundBrief(out({ risks: [risk([ref('caller.ts', 5, 9), ref('caller.ts', 5, 6)])] }), retained, files);
    expect(g2.risks[0]!.file_refs).toEqual(['caller.ts:5-9', 'caller.ts:5']);
  });
  it('AC-27: caps 5 risks / 7 focus and truncates text with an ellipsis', () => {
    const g = groundBrief(
      out({
        summary: 'x'.repeat(2000),
        risks: Array.from({ length: 9 }, () => risk([ref('src/a.ts', 41)], 'T'.repeat(200))),
        review_focus: Array.from({ length: 12 }, (_, i) => ({ file: 'src/b.ts', line: i % 2 ? 1 : 10, reason: 'r'.repeat(500) })),
      }), retained, files);
    expect(g.risks).toHaveLength(5);
    expect(g.summary.length).toBeLessThanOrEqual(600);
    expect(g.summary.endsWith('…')).toBe(true);
    expect(g.risks[0]!.title.length).toBeLessThanOrEqual(80);
    expect(g.review_focus.length).toBeLessThanOrEqual(2); // dedup (file,line) leaves 2
    expect(g.review_focus[0]!.reason.length).toBeLessThanOrEqual(200);
  });
  it('AC-28: fallback focus fills from core files by churn', () => {
    const g = groundBrief(out({ review_focus: [{ file: 'nope.ts', line: 1, reason: 'r' }] }), retained, files);
    expect(g.focus_source).toBe('fallback');
    expect(g.review_focus).toEqual([
      { file: 'src/b.ts', line: 1, reason: 'Largest core change (+30 −0)' },
      { file: 'src/a.ts', line: 40, reason: 'Largest core change (+10 −2)' },
    ]);
  });
  it('AC-28: model focus keeps source "model"', () => {
    const g = groundBrief(out({ review_focus: [{ file: 'src/a.ts', line: 40, reason: 'r' }] }), retained, files);
    expect(g.focus_source).toBe('model');
  });
});
