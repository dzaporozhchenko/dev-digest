import { describe, it, expect } from 'vitest';
import { newSideRanges } from '../src/modules/brief/hunks.js';

describe('brief hunks', () => {
  it('AC-18: returns new-side ranges from headers only, never the body', () => {
    const patch = '@@ -1,3 +40,13 @@ fn\n HUNK_BODY_SENTINEL\n@@ -50 +70 @@\n-x\n+y\n@@ -9,2 +0,0 @@\n-a\n-b';
    const r = newSideRanges(patch);
    expect(r).toEqual([[40, 52], [70, 70]]);
    expect(JSON.stringify(r)).not.toContain('SENTINEL');
  });
  it('AC-18: no patch -> no ranges', () => {
    expect(newSideRanges(null)).toEqual([]);
  });
});
