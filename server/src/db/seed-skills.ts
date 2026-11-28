/**
 * Built-in skills used by the seed, linked (in this order) to the skill-driven
 * reviewers. A skill's `description` is its interface — a directive stating when
 * the skill applies and what it makes the agent flag.
 *
 * One more skill (`api-versioning-policy`) is deliberately NOT seeded: it ships
 * as `docs/skill-samples/api-versioning-policy.zip` to exercise the import path.
 */

export interface SeedSkill {
  name: string;
  description: string;
  type: 'rubric' | 'convention' | 'security' | 'custom';
  body: string;
}

export const TEST_QUALITY_SKILLS: SeedSkill[] = [
  {
    name: 'branch-coverage-check',
    description:
      'When a diff adds or changes a conditional, flag every branch (else, early return, catch, default case) that no test in the diff exercises.',
    type: 'rubric',
    body: `# Branch coverage check

For every changed production function, enumerate its outcomes and match each one
to a test in the diff.

## Enumerate
- Each side of every \`if\` / ternary / \`&&\` / \`??\` short-circuit.
- Every early \`return\` and every \`throw\`.
- Every \`catch\` block and every rejected-promise path.
- Every \`switch\` case including \`default\`.

## Flag
- A branch with **no** test reaching it → WARNING, cite the production line of the
  branch (not the test file), and name the input that would reach it.
- An error path (\`throw\` / \`catch\` / 4xx response) with no test → WARNING even when
  the happy path is tested: error paths are where regressions hide.
- A test file that only asserts the success case of a function with ≥ 2 outcomes →
  say so explicitly in the finding title ("only the happy path is tested").`,
  },
  {
    name: 'corner-case-hunter',
    description:
      'When tests cover input-handling code, flag missing boundary and degenerate inputs: empty, zero, negative, max, null/undefined, duplicates, unicode.',
    type: 'rubric',
    body: `# Corner-case hunter

Look at what the changed code accepts and check the tests probe its edges.

## Checklist per input
- Collections: empty, single element, duplicates, very large.
- Numbers: 0, negative, the exact limit, limit ± 1, NaN, non-integer.
- Strings: empty, whitespace-only, very long, unicode / emoji, case variants.
- Optional values: \`null\`, \`undefined\`, missing key vs key with \`undefined\`.
- Time: DST change, month end, leap day, time zones.
- Pagination / ranges: first page, last page, past the end, inclusive vs exclusive bound.

## Flag
- A comparison against a limit (\`<\`, \`<=\`, \`>=\`) with no test at the limit itself →
  WARNING ("off-by-one boundary untested"), cite the comparison line.
- Parsing / validation code with no test for invalid input → WARNING.`,
  },
  {
    name: 'over-mocking-smell',
    description:
      'When tests use mocks, flag tests that mock the unit under test, assert only on mock calls, or mock so much that the real logic never runs.',
    type: 'rubric',
    body: `# Over-mocking smell

A test should fail when the behaviour it covers breaks.

## Flag
- The module under test is itself mocked (\`vi.mock\` of the file being tested).
- The only assertions are \`toHaveBeenCalled*\` on mocks, with nothing about the
  returned value or resulting state → WARNING: it pins implementation, not behaviour.
- A mock returns a value and the test asserts that same value back (tautology).
- Pure functions (no I/O) are mocked instead of called.
- A DB / HTTP boundary is mocked in a test whose name claims to cover the
  integration ("persists …", "calls the API …").

Do NOT flag mocking real external I/O (network, LLM, clock) at the boundary — that
is correct.`,
  },
  {
    name: 'flaky-test-patterns',
    description:
      'Flag test code whose outcome depends on wall-clock time, timers, ordering, randomness, shared state, or real network — patterns that make tests flaky.',
    type: 'rubric',
    body: `# Flaky test patterns

## Flag (WARNING unless noted)
- \`Date.now()\` / \`new Date()\` in the code under test without fake timers or an
  injected clock; asserting on formatted current dates.
- \`setTimeout\` / \`sleep\` used to "wait for" async work instead of awaiting it.
- Assertions on the order of results from an unordered source (object keys, \`Promise.all\`
  over racing work, SQL without \`ORDER BY\`).
- \`Math.random()\` / random ids without a seed in assertions.
- Tests sharing mutable module-level state or DB rows without reset between tests.
- Real network calls in unit tests → CRITICAL if they hit a production endpoint.
- \`it.only\` / \`describe.only\` committed → WARNING (silently skips the rest).`,
  },
];

export const API_CONTRACT_SKILLS: SeedSkill[] = [
  {
    name: 'route-signature-breaking-change',
    description:
      'When a diff touches an HTTP route definition, flag any change that breaks existing callers: path, method, renamed/removed/newly-required params or body fields.',
    type: 'rubric',
    body: `# Route signature: breaking-change check

Compare the route before and after the diff.

## Breaking (CRITICAL when a client in this repo or a published client uses it)
- Path or method changed, or a route removed, with no alias kept.
- A path/query/body field renamed or removed.
- An optional field made required, or a new required field added.
- A field's type narrowed (e.g. \`string\` → enum, \`number\` → \`int\`, max length lowered).
- A zod schema switched to \`.strict()\` so unknown fields now 422.
- Auth added to a previously public route.

## How to report
- Title the finding "Breaking API change: …" and cite the changed schema / route line.
- Say which caller breaks (client hook, CI runner, external user) and what they get
  (404, 422, missing field).
- Suggest the non-breaking alternative: accept both shapes, keep the old route as an
  alias, or version the route.

## Not a finding
Adding an optional field, adding a new route, or widening an accepted type.`,
  },
  {
    name: 'response-shape-compat',
    description:
      'When a diff changes what a route or shared contract returns, flag removed/renamed response fields, changed types or nullability, and changed status codes.',
    type: 'rubric',
    body: `# Response shape compatibility

## Flag
- A response field removed or renamed → CRITICAL if a client reads it.
- A field's type changed (string ↔ number, object ↔ array) → CRITICAL.
- A field that was always present becomes nullable/optional → WARNING (clients that
  dereference it will crash).
- Status code changed (200 → 201, 404 → 200 with empty body, 4xx → 5xx) → WARNING.
- An error envelope shape changed → WARNING.
- In a repo with mirrored contracts (e.g. two copies of a shared package), a change
  made to one copy but not the other → WARNING.

Cite the line where the response shape or contract is declared.`,
  },
];
