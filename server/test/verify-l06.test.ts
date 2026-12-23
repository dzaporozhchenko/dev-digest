import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// Repo-level invariants of the L06/L08 eval pipeline that no other test owns. No DB, no model.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const SHARED = ['server/src/vendor/shared', 'client/src/vendor/shared'];

describe('verify:l06 — eval pipeline invariants', () => {
  it('the eval Zod contract is byte-identical in the server and client copies of @devdigest/shared', () => {
    const [server, client] = SHARED.map((dir) => read(`${dir}/contracts/eval-pipeline.ts`));
    // the mirror must not drift (root CLAUDE.md: edit both copies in one change)
    expect(client).toBe(server);
  });

  it('both shared barrels re-export the eval contract', () => {
    for (const dir of SHARED) {
      // a contract that is not re-exported is invisible to `@devdigest/shared` imports
      expect(read(`${dir}/index.ts`)).toContain("export * from './contracts/eval-pipeline.js'");
    }
  });

  it('the eval pipeline spec is present', () => {
    // the spec is the source of the ACs these tests trace to
    expect(existsSync(join(ROOT, 'specs/eval-pipeline.md'))).toBe(true);
  });
});
