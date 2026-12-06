import { describe, it, expect } from 'vitest';
import { classifyFile } from '../src/modules/smart-diff/classify.js';
import { ROLE_ORDER } from '../src/modules/smart-diff/constants.js';

/** path → role. First matching rule wins: boilerplate → tests → wiring → docs → core. */
const TABLE: [string, string][] = [
  // boilerplate
  ['pnpm-lock.yaml', 'boilerplate'],
  ['client/package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/main.js', 'boilerplate'],
  ['agent-runner/dist/index.js', 'boilerplate'],
  ['build/out.js', 'boilerplate'],
  ['src/__snapshots__/a.snap', 'boilerplate'],
  ['a/b.snap', 'boilerplate'],
  ['src/api.generated.ts', 'boilerplate'],
  ['public/app.min.js', 'boilerplate'],
  // tests
  ['src/a.test.ts', 'tests'],
  ['src/a.test.tsx', 'tests'],
  ['server/test/foo.it.test.ts', 'tests'],
  ['src/a.spec.ts', 'tests'],
  ['server/test/helpers/pg.ts', 'tests'],
  ['pkg/tests/util.ts', 'tests'],
  ['src/__tests__/x.ts', 'tests'],
  ['e2e/flows/a.json', 'tests'],
  // wiring
  ['client/src/lib/hooks/index.ts', 'wiring'],
  ['src/index.js', 'wiring'],
  ['vitest.config.ts', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['server/tsconfig.build.json', 'wiring'],
  ['.eslintrc.json', 'wiring'],
  ['.env.example', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  ['.claude/settings.json', 'wiring'],
  // docs
  ['docs/plans/x.md', 'docs'],
  ['docs/diagram.png', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['README', 'docs'],
  ['LICENSE', 'docs'],
  ['server/README.md', 'docs'],
  // core
  ['server/src/modules/reviews/service.ts', 'core'],
  ['client/src/app/page.tsx', 'core'],
  ['server/src/db/migrations/0001_x.sql', 'core'],
  // contested cases (decisions pinned here)
  ['src/__tests__/__snapshots__/x.snap', 'boilerplate'], // snapshot inside tests dir: boilerplate wins
  ['.claude/skills/security/SKILL.md', 'wiring'], // wiring outranks docs
  ['e2e/README.md', 'tests'], // tests outrank docs: e2e docs live with the suite
  // normalization
  ['./src/a.ts', 'core'],
  ['src\\a.ts', 'core'],
  ['.\\src\\a.test.ts', 'tests'],
];

describe('classifyFile', () => {
  it.each(TABLE)('%s → %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });
});

describe('ROLE_ORDER', () => {
  it('lists the five roles core → tests → wiring → docs → boilerplate', () => {
    expect([...ROLE_ORDER]).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });
});
