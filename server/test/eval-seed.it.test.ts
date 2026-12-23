import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import { SECURITY_REVIEWER_EVAL_CASES } from '../src/db/seed-evals.js';
import * as t from '../src/db/schema.js';
import { validateCaseInput } from '../src/modules/eval/validation.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('curated eval seed (AC-49)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    await seed(pg.handle.db); // second run must be a no-op
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('seeds >= 8 Security Reviewer cases exactly once after a double seed', async () => {
    const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, 'Security Reviewer'));
    const rows = await pg.handle.db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agent!.id));
    // idempotent: no duplicates, all curated names present
    expect(rows.length).toBe(SECURITY_REVIEWER_EVAL_CASES.length);
    expect(rows.length).toBeGreaterThanOrEqual(8);
  });

  it('has the AC-49 mix: >=5 must_find, >=2 must_not_flag-only, 1 clean', () => {
    const only = (c: (typeof SECURITY_REVIEWER_EVAL_CASES)[number]) =>
      c.expectations.every((e) => e.kind === 'must_not_flag');
    const withFind = SECURITY_REVIEWER_EVAL_CASES.filter((c) => c.expectations.some((e) => e.kind === 'must_find'));
    expect(withFind.length).toBeGreaterThanOrEqual(5);
    expect(SECURITY_REVIEWER_EVAL_CASES.filter(only).length).toBeGreaterThanOrEqual(2);
    expect(SECURITY_REVIEWER_EVAL_CASES.some((c) => c.name === 'clean-refactor-no-flags')).toBe(true);
  });

  it.each(SECURITY_REVIEWER_EVAL_CASES.map((c) => [c.name, c] as const))(
    'case %s passes validateCaseInput',
    (_n, c) => {
      // throws ValidationError when a hunk/line/contradiction rule is violated
      expect(() => validateCaseInput(c)).not.toThrow();
    },
  );
});
