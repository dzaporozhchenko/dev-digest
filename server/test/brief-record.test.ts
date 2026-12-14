import { describe, it, expect } from 'vitest';
import { buildRecord, BriefTooLargeError } from '../src/modules/brief/record.js';
import type { Grounded } from '../src/modules/brief/grounding.js';
import { RECORD_MAX_BYTES } from '../src/modules/brief/constants.js';

const provenance = {
  intent: { status: 'absent' as const, stale: null, truncated: false },
  blast: { status: 'absent' as const, caller_files: 0, truncated: false },
  diff: { status: 'used' as const, files: 1, files_listed: 1, truncated: false },
  description: { status: 'absent' as const, chars: 0, truncated: false },
  specs: { status: 'absent' as const, docs: [], truncated: false },
};
const usage = { provider: 'p', model: 'm', tokens_in: 1, tokens_out: 1, cost_usd: null, input_tokens_estimated: 1, latency_ms: 1 };
const base = (g: Partial<Grounded>): Grounded => ({
  summary: 's', risks: [], review_focus: [], focus_source: 'model',
  grounding: { risks_dropped: 0, refs_dropped: 0, focus_dropped: 0, lines_repaired: 0 }, ...g,
});
const mk = (grounded: Grounded) =>
  buildRecord({ prId: 'p', headSha: 'sha', generatedAt: new Date().toISOString(), grounded, usage, provenance });

describe('brief record', () => {
  it('AC-27: builds a valid record', () => {
    expect(mk(base({})).schema_version).toBe(1);
  });
  it('AC-27: oversized multibyte record is trimmed to <= 32 KB bytes (focus first, then risks)', () => {
    const path = '漢'.repeat(600);
    const risks = Array.from({ length: 5 }, () => ({
      kind: 'other', title: 't', explanation: '字'.repeat(600), severity: 'low' as const,
      file_refs: Array.from({ length: 5 }, (_, i) => `${path}${i}:1-2`),
    }));
    const focus = Array.from({ length: 7 }, (_, i) => ({ file: `${path}${i}`, line: 1, reason: '字'.repeat(200) }));
    const rec = mk(base({ risks, review_focus: focus }));
    expect(Buffer.byteLength(JSON.stringify(rec), 'utf8')).toBeLessThanOrEqual(RECORD_MAX_BYTES);
    expect(rec.grounding.focus_dropped).toBeGreaterThan(0);
  });
  it('AC-27: impossible to fit -> BriefTooLargeError', () => {
    expect(() => mk(base({ summary: 'x'.repeat(RECORD_MAX_BYTES) }))).toThrow(BriefTooLargeError);
  });
});
