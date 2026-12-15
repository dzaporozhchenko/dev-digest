# L07 PR Brief — звіти plan-verifier

Звіти агента `plan-verifier` у тому вигляді, як він їх повернув (без редагування). Спершу — фінальний
(повторна перевірка після `test-writer`), нижче — перший прогін після `/run-plan`.

**Статус відкритих пунктів після звітів (дописано основною сесією):**
- **AC-45, AC-46, S11** (Unverifiable — «PR ще не існує») закриває PR #15: опис PR містить нотатку
  cross-model review, підсумок цього звіту, ретро й звіт про вартість; цей файл — повний звіт.
- **e2e для AC-30/31/34** — рішення користувача: не писати (e2e harness забороняє LLM-виклики й
  мутації); покриття — jsdom-тести + ручна перевірка.
- **Флейк `server` integration** (`waitForPrRuns`, 10 с) — відтворюється на чистому `main`, поза обсягом PR.

---

## 1. Фінальний звіт (повторна перевірка)

# Verification Report: PR Brief (L07)

Plan: `docs/plans/L07-task.md` (spec `specs/2026-12-14-pr-brief.md`) · Bundle/base: `.git/devdigest-review.diff` / main · Mode: standard
Verdict: INCOMPLETE · Met 55 · Partially met 0 · Not met 0 · Unverifiable 3
Met: AC-1–AC-44, S0–S10 (the previous run's result, product code unchanged; AC-8 and AC-43 re-checked this run).

## Not Met
None.

## Unverifiable
| ID | Requirement | Reason |
|---|---|---|
| AC-45 | post-implementation PR/retro/cost | Pending; it exists only after the PR is opened. |
| AC-46 | post-implementation PR/retro/cost | Pending, same reason. |
| S11 | post-implementation step | Pending, same reason. |

## Re-checked this run (Inspection of `server/test/brief.it.test.ts`)
- **AC-43a** (log leak), lines 281–299. The test spies on all six `app.log` levels and forces a provider error whose message contains `API_KEY`. It asserts that the reason is `llm_failed` and that `lines` contains `'brief: model call'`, so the capture is not vacuous. It then asserts that the joined log lines do not contain `API_KEY`. Met for the brief path. The spy covers only `app.log`'s own methods, so a separate child logger would not be captured. That is a limit of the test, not a failure.
- **AC-43b** (document sentinel), lines 301–333. A real clone directory holds `docs/arch.md` with the sentinel, and an agent has `context_docs` pointing at it. The test asserts that `llm.calls` contains the sentinel, so the document was really used. It asserts `provenance.specs.status` is `'used'` and that the provenance holds the path. It asserts the sentinel is absent from the stored brief JSON, the GET response and the jobs rows. Met.
- **AC-8**, lines 335–354. The test inserts a repo, calls `GET /repos/:id/pulls` (200, at least one PR) and `POST /poll` (below 300), then waits for `jobs.onIdle()`. For every PR it asserts state `none`, `job` null, `last_attempt` null, 0 brief jobs, 0 brief rows and 0 model calls. Met. It goes through the HTTP import and poll path, but the fixture is the stub import.
- **`llm_unconfigured`**, lines 356–364. With no key for openai, the reason is `llm_unconfigured`, the state is `none`, and there are 0 structured calls. Met at integration level.

## Gates
`scripts/gates.sh --check`, hash 67cf948b42776e22, as supplied by the caller (I did not re-run it).
- All PASS except server integration.
- `project-context.it` "review run: attached docs…" fails once. It passes 3/3 when run alone, and the `waitForPrRuns` timing flake was seen earlier on pristine main.
- `conventions.it` suite setup fails with "No host port found for host IP" from Testcontainers (Docker environment).
- Both are treated as environment flakes. Neither touches the brief code.

## Зміни поза планом
Немає for the brief code. The caller says the user's unrelated local changes were excluded from the bundle.

## Прогалини в тестах / зауваження до плану
1. **Still open: no e2e for AC-30/31/34.** They are covered only by jsdom tests. The e2e harness forbids LLM calls and mutations, and no `pr_brief` seed exists. This waits on a user decision.
2. **Closed: AC-43.** The log check and the document sentinel now exist (see above).
3. **Closed: AC-8.** It now goes through the real import and poll routes.
4. **Closed: `llm_unconfigured`.** It now has an integration test.
5. **New, minor:** the AC-43 log test only observes `app.log` method spies. Request-level child loggers are not covered.
6. **Environment flakes** affect two server integration suites (see Gates). Neither failure was caused by this change.

Skipped: I did not re-run gates and did not open the PR-pending items.
---

## 2. Перший звіт (після /run-plan)

# Verification Report: PR Brief (L07)

Plan: `docs/plans/L07-task.md` (spec `specs/2026-12-14-pr-brief.md`) · Bundle: `.git/devdigest-review.diff` (base main) · Mode: standard
Verdict: INCOMPLETE · Met 43 AC (AC-1…AC-44) + S0–S10 · Partially met 0 · Not met 0 · Unverifiable 3 (AC-45, AC-46, S11)
Met: AC-1–AC-44, S0–S10, X (History, auto-generation, MCP, no schema or migration change: the newest migration is still `0014_project_context_docs.sql` and no schema files are in the diff).

Evidence was gathered by Inspection plus the cached gates, not by re-running each test.

## Not Met
Немає.

## Unverifiable
| ID | Reason |
|---|---|
| AC-45 | The PR body, cross-model review note and final verifier report do not exist yet (S11, post-implementation). |
| AC-46 | The PR body, retro and cost report do not exist yet (S11). |
| S11 | Verification and PR are pending, as agreed with the main session. |

## Gates
CACHED, hash 4358f20a68965d33.
- PASS server typecheck
- PASS server unit: 487 passed
- FAIL server integration: 4 failed, 104 passed. Failures are `conventions.it` (1 test) and `reviews.it` (3 tests), all 10 s timeouts in `waitForPrRuns`.
  - The main session reports the same tests fail on a pristine `main` copy, so I treated this as a pre-existing flake. I did not re-confirm that myself.
  - Passing in the log: `brief.it.test.ts` (12 tests, covering AC-2/3/6/7/8/9/12/19/23/29/42/43) and `pulls-snapshot.it.test.ts` (3 tests).
- PASS client typecheck
- PASS client test: 301 passed, including PrBriefSection, brief hook, brief-refs, DiffTab, FileCard and SmartDiffView.

## Spot-check evidence
- AC-21: `diff` of the server and client copies of `brief.ts` and `pr-brief.ts` is empty.
- AC-14/16/17/18/22: constants and tests found.
  - `server/src/modules/brief/constants.ts` sets `MODEL_TIMEOUT_MS=60_000`, `STUCK_MS=90_000` and `INPUT_TOKEN_BUDGET=8000`.
  - `service.ts:213` sets `maxRetries: 0`.
  - `server/test/brief-hunks.test.ts` uses `HUNK_BODY_SENTINEL`.
- Every AC-1…AC-43 appears as an `AC-N` tag in at least one test file under `server/test` or `client/src`. This is a tag check, not a check of what each assertion proves.
- Client wiring:
  - `PrBriefSection.tsx` imports `VerdictBanner` (AC-35).
  - The brief hook polls via `refetchInterval` and stops when the state is no longer `generating` (AC-13).
  - `FileCard.tsx` calls `scrollIntoView` and highlights the line for 2500 ms (AC-31).
  - I found no `dangerouslySetInnerHTML` or raw `<a>` in the new components (AC-41).

## Зміни поза планом
- Untracked files that belong to no plan step, consistent with your note that they are unrelated local changes:
  - `docs/demos/L02-task.md`
  - `docs/demos/L04-smart-diff.md`
  - `docs/plans/L03-lab.md`
  - `client/pnpm-workspace.yaml`
  - `server/pnpm-workspace.yaml`
- I mapped the rest of the diff to S1–S10 and found no other stray files.

## Прогалини в тестах / зауваження до плану
- AC-30, AC-31 and AC-34 are covered by component tests only (`DiffTab.test.tsx`, `FileCard.test.tsx`, `SmartDiffView.test.tsx`, `page.test.tsx`). I found no e2e or browser run of the deep-link flow.
- The `reviews`, `conventions` and `skills` integration flake remains a regression-signal gap. It is not tied to any AC.