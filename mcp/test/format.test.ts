import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ToolError } from '../src/errors.ts';
import { fitToBudget, meetsMinSeverity, parseArgs, severityRank, toolError, toolResult, truncateText } from '../src/format.ts';

describe('format', () => {
  it('toolResult carries the same JSON in structuredContent and text', () => {
    const data = { a: 1, b: ['x'] };
    const r = toolResult(data);
    expect(r.structuredContent).toEqual(data);
    expect(JSON.parse((r.content[0] as { text: string }).text)).toEqual(data);
    expect(r.isError).toBeUndefined();
  });

  it('toolError sets isError with the message', () => {
    expect(toolError('nope')).toEqual({ isError: true, content: [{ type: 'text', text: 'nope' }] });
  });

  it('orders severities CRITICAL > WARNING > SUGGESTION', () => {
    expect(severityRank('CRITICAL')).toBeLessThan(severityRank('WARNING'));
    expect(severityRank('WARNING')).toBeLessThan(severityRank('SUGGESTION'));
    expect(meetsMinSeverity('CRITICAL', 'WARNING')).toBe(true);
    expect(meetsMinSeverity('SUGGESTION', 'WARNING')).toBe(false);
    expect(meetsMinSeverity('WARNING', 'WARNING')).toBe(true);
  });

  it('fitToBudget keeps leading items and flags truncation', () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ i, pad: 'x'.repeat(100) }));
    const render = (kept: typeof items) => ({ findings: kept });
    const all = fitToBudget(items, render, 1_000_000);
    expect(all.truncated).toBe(false);
    expect(all.items).toHaveLength(50);
    const cut = fitToBudget(items, render, 2000);
    expect(cut.truncated).toBe(true);
    expect(cut.items.length).toBeGreaterThan(0);
    expect(cut.items[0]).toBe(items[0]);
    expect(JSON.stringify(render(cut.items)).length).toBeLessThanOrEqual(2000);
  });

  it('truncateText adds an ellipsis', () => {
    expect(truncateText('abcdef', 4)).toBe('abc…');
    expect(truncateText('abc', 4)).toBe('abc');
  });

  it('parseArgs reports paths and rejects unknown keys', () => {
    const S = z.strictObject({ n: z.number().int().min(1) });
    expect(parseArgs(S, { n: 2 })).toEqual({ n: 2 });
    expect(() => parseArgs(S, { n: 0 })).toThrow(ToolError);
    expect(() => parseArgs(S, { n: 1, extra: true })).toThrow(/Invalid arguments/);
    expect(() => parseArgs(S, undefined)).toThrow(/n:/);
  });
});
