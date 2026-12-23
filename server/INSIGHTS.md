# Engineering Insights — `@devdigest/api`

**Contract.** Append-only, hard-won findings only. Add a line here only if a competent
engineer who has already read `CLAUDE.md` and `README.md` would do something *different*
tomorrow because of it. Already stated in `CLAUDE.md`, a README, or library docs → it does
not belong here. Max 3 new entries per session; **zero is the normal outcome.** Never edit
or delete an existing entry — correct one by appending a `Supersedes:` entry. Newest wins.

**Scope:** Fastify, Drizzle, Postgres/pgvector, jobs and SSE, DI adapters, and everything under `src/modules/` including `repo-intel`.

**Format:** `- **Claim.** Mechanism + evidence + what to do. <path> · YYYY-MM-DD`

**Rules:** `.claude/skills/engineering-insights/SKILL.md`

---

## What Doesn't Work

_Approaches that looked right and failed, with the reason. The highest-value section._

- **Inject an it-test's mock LLM under the feature's `defaultProvider`, not the provider another
  test used.** `resolveFeatureModel` picks the provider from `FEATURE_MODELS` (`risk_brief` →
  `openai`, `onboarding` → `openrouter`); a mock registered under the wrong key is never selected,
  so the job calls the real adapter and ends `llm_failed` without any error pointing at the test
  setup. Look up the feature's `defaultProvider` in `src/vendor/shared/contracts/platform.ts` first.
  `server/test/brief.it.test.ts` · 2026-12-14

## What Works

_Non-obvious approaches that succeeded where the obvious one didn't._

- **To make a JobRunner job call a paid API at most once, rethrow failures as a plain
  `Error`.** `withRetry`'s default predicate retries anything with `status`/`statusCode`
  ≥ 500 — which includes our own `ConfigError` (500, e.g. a missing API key) and
  upstream LLM 5xx — so a failing handler silently runs up to 3×. The conventions job
  wraps every failure in `ExtractionError` (no status/code), keeping JobRunner's
  timeout + `jobs` row bookkeeping; `conventions.it.test.ts` asserts one call on a 500.
  `server/src/modules/conventions/service.ts` · 2026-11-28

## Codebase Patterns

_Structural facts about this code that are not written down elsewhere._

- **An it-test that needs a `running` agent run must insert it AFTER `buildApp()`.**
  `buildApp()` awaits `reapStaleRunningRuns` on boot and marks every `agent_runs` row with
  status `running` as failed, so a row inserted before the app is built is already reaped
  when the test reads it. Build the app first, then insert the row.
  `server/test/runs-lookup.it.test.ts:100-106`, `server/src/app.ts:82` · 2026-12-06

- **A "secret is absent from the logs" it-test passes vacuously unless you set `LOG_LEVEL=info`.**
  Under `NODE_ENV=test` the level is `silent`, and `buildApp` then passes `logger: false`, so
  `app.log.*` are no-ops and spying on them captures nothing. Build the app with
  `LOG_LEVEL: 'info'`, spy on every `app.log` level, and also assert that an expected line (e.g.
  `brief: model call`) was captured. `server/src/app.ts`, `server/test/brief.it.test.ts` · 2026-12-14

## Tool & Library Notes

_Where a tool or library behaved differently from its documentation **in this repo**.
Not a summary of docs._

_(none yet)_

## Recurring Errors & Fixes

_Error string → cause → fix. Only errors seen more than once, or whose cause was
non-obvious._

- **`Cannot read properties of undefined (reading 'skills_meta')` in the integration lane is a
  pre-existing flake, not your change.** It hits `conventions.it.test.ts` or `skills.it.test.ts`
  (whichever runs first) intermittently in a full `.it.test` run; the same file passes alone, and a
  clean `main` worktree reproduced it once in two runs. Rerun `./scripts/gates.sh` before
  debugging, and only investigate if it fails twice in a row. `server/test/conventions.it.test.ts` · 2026-12-02

- **`reviews.it.test.ts` › "dual-provider structured output: anthropic" (and sometimes "finding
  actions") timing out at 10 s is a pre-existing flake, not your change.** It uses `MockLLMProvider`,
  so adapter edits cannot cause it; a clean worktree at the pre-L06 base failed it 1 of 3 runs alone.
  Rerun before debugging; investigate only if it fails twice in a row. `server/test/reviews.it.test.ts` · 2026-12-13

- **"structured output failed schema validation" from a reasoning model (default
  `deepseek/deepseek-v4-flash` via OpenRouter) is usually truncation, not bad JSON.** Hidden reasoning
  tokens count against `max_tokens`: an onboarding run at 2,500 spent 1,964 on reasoning, hit
  `finish_reason: "length"`, and the cut-off JSON surfaced as `llm_invalid`. Budget structured calls
  for reasoning + output (onboarding uses 8,000); to diagnose, log `finish_reason` and
  `usage.completion_tokens_details.reasoning_tokens` from the raw response. `server/src/modules/onboarding/constants.ts` · 2026-12-13

## Open Questions

_What we don't know yet, phrased so a future session can answer it. When one is answered,
append the answer as an entry in the section above and append `Answered:` here._

_(none yet)_
