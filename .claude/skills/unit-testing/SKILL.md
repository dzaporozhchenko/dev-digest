---
name: unit-testing
description: "Rules for hermetic unit tests (*.test.ts / *.test.tsx, never *.it.test.ts) in DevDigest server/, reviewer-core/ and client/: fixed clock, cleanup after every test, mock only I/O boundaries, LLM through a fake provider, no snapshots of dynamic output, a behaviour comment before every assertion. TRIGGER when: writing or reviewing a *.test.ts unit test, \"unit test\", \"mock\", \"fake timers\", \"snapshot\", \"flaky test\", testing code that calls an LLMProvider. Does NOT cover: integration tests (*.it.test.ts, real Postgres), RTL query/interaction style (use react-testing-library), e2e flows."
---

# Unit testing rules

Applies only to hermetic unit tests: files named `*.test.ts` / `*.test.tsx` that are **not**
`*.it.test.ts`. They run without Docker, without network and without a real clock.

## 1. Fixed clock

- Never call `Date.now()`, `new Date()` or `Math.random()` directly in a test body.
- Time-dependent code runs under `vi.useFakeTimers()` with a fixed date:
  `vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))`.
- Ids come from deterministic fixtures (`'run-1'`, `'pr-42'`), not random generators.

## 2. Cleanup after every test

- Every resource a test opens has a matching `afterEach` / `afterAll`: fake timers
  (`vi.useRealTimers()`), mocks and spies (`vi.restoreAllMocks()`), stubbed globals
  (`vi.unstubAllGlobals()`), temp dirs, servers (`app.close()`).
- No state leaks between tests: each test must pass when run alone and in any order.

## 3. Mock only I/O boundaries

- Prefer real objects. Mock only I/O seams: network, DB connection, clock, filesystem, browser APIs,
  unimplemented adapters.
- Never mock the unit under test itself or its pure helpers.

## 4. LLM through a fake provider

- Code that talks to an LLM gets a fake injected at the `LLMProvider` interface:
  `MockLLMProvider` from `server/src/adapters/mocks.ts`, or a small inline object that satisfies
  `LLMProvider` when you need to record calls.
- Assert on the **parsed structure** of the result (fields, types, counts), never on raw text or
  exact LLM-generated strings.
- Prompt quality belongs in an eval harness, not in vitest.

## 5. No snapshots of dynamic output

- No `toMatchSnapshot()` / `toMatchInlineSnapshot()` for output that contains LLM text, timestamps or
  generated ids.
- Use `toMatchObject()` with `expect.any(String)` / `expect.any(Number)` for the dynamic fields.

## 6. A behaviour comment before every assertion

- Before each `expect`, write a comment that states the behavioural contract, not the code:
  `// a finding outside the diff must be dropped`.
- If the contract is unclear, leave `// TODO: contract unclear — skipping assertion` instead of
  pinning down whatever the code currently does (that would be a tautological test).

## Example

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockLLMProvider } from '../../server/src/adapters/mocks.js';

describe('runReview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps only findings grounded in the diff', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const result = await runReview({ llm, diff });

    // a finding on a line outside the diff must be dropped
    expect(result.findings).toHaveLength(1);
    // the surviving finding keeps its file and a timestamp
    expect(result.findings[0]).toMatchObject({ file: 'src/a.ts', createdAt: expect.any(String) });
  });
});
```
