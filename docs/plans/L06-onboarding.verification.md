# Verification: L06 Onboarding Generator — AC → task → test → commit

Branch: `L06-onboarding` · Spec: `specs/2026-12-13-onboarding-generator.md` · Plan: `docs/plans/L06-onboarding.md` · Date: 2026-12-13

**Verdict: PASS** — 50/50 AC ✅ (AC-6 was the only open row; closed in `d7f525b`). Gates at code hash `374800aaf1481048`:
server typecheck ✅ · server unit 449 ✅ · server integration 93 ✅ · client typecheck ✅ · client tests 272 ✅.

## SDD pipeline commits

| Stage | Agent | Commit |
|---|---|---|
| Spec (50 EARS AC, D1–D21, 0 open clarifications) | spec-creator | `b407b56` |
| Plan rev 2 after cross-model review (Sonnet 5.5: 3 MAJOR + 10 MINOR resolved) | implementation-planner | `d0964e7` |
| Implementation S1–S12 (multi-agent, 4 phases) | implementer ×7 | `f7dcfa6` (**I**) |
| Architecture-review fixes A1–A3 + AC-8 defect from spec-derived test | architecture-reviewer → main | `dda1876` (**F**) |
| Spec-derived acceptance tests | test-writer | `03824b8` (**A**) |
| AC-6 open row closed | plan-verifier → main | `d7f525b` (**V**) |

Test-file abbreviations (under `server/test/` unless noted): `acc` onboarding-acceptance.test.ts · `acc.it` onboarding-acceptance.it.test.ts · `it` onboarding.it.test.ts · `svc` onboarding-service.test.ts · `mrg` onboarding-merge.test.ts · `drv` onboarding-derive.test.ts · `prm` onboarding-prompt.test.ts · `skl` onboarding-skeleton.test.ts · `rank`/`kf`/`mg` repo-intel-facts-{ranking,key-files,module-graph}.test.ts · `retry` llm-structured-retries.test.ts · `cacc` client `app/repos/[repoId]/onboarding/acceptance.test.tsx` · `view` OnboardingTourView.test.tsx.

## Matrix

| AC | Step | Test(s) | Commit | Status |
|---|---|---|---|---|
| 1 | S9 | acc "AC-1: start answers within 500 ms…"; acc.it "AC-1/AC-2…" | I, F, A | ✅ |
| 2 | S9 | acc "AC-2: concurrent starts share one job…"; svc "two parallel starts enqueue once" | I, A | ✅ |
| 3 | S7, S10 | hooks/onboarding.test.ts "generating → ready, no further requests"; view "generating: polite status" | I | ✅ |
| 4 | S9 | it "GET before any run → none"; acc/acc.it "AC-4/AC-31…" | I, A | ✅ |
| 5 | S9 | acc.it "AC-5: … exactly one tour row"; it "replace after two successes" | I, A | ✅ |
| 6 | S9, S10 | it "failing 3rd run keeps the tour, llm_failed"; svc "skeleton keeps previous good tour"; cacc "AC-6: … 'Regenerate failed — showing tour from <date>'" | I, A, **V** | ✅ (was ⚠️ wrong UI copy) |
| 7 | S9 | it "no API key → skeleton llm_unconfigured"; svc "ConfigError…" | I | ✅ |
| 8 | S9, S10 | acc "AC-8: unexpected failure…", "AC-8: running row older than 150 s…"; it "orphaned running row…"; TourStatusBanner "first-attempt failure" | I, **F**, A | ✅ (defect: +30 s grace, fixed) |
| 9 | S9, S12 | svc "LLM 500 → exactly one call"; retry "maxRetries:0 … one HTTP call" + SDK option `{maxRetries:0}`; acc "D12 budgets" | I, **F**, A | ✅ (A1: SDK retry, fixed) |
| 10 | S2, S5 | acc "AC-10/AC-13: … populated facts_summary" | I, A | ✅ |
| 11 | S2 | rank "pagerank × (1 + hotness), not alphabetical"; "ties: in-degree, path" | I | ✅ |
| 12 | S2 | rank "excludes junk even with top rank"; acc "AC-12 via real facade" | I, A | ✅ |
| 13 | S2, S6 | acc "AC-13…" ×3; mg "structure ≤25"; drv "routes capped at 40" | I, A | ✅ |
| 14 | S6 | prm "3,000-file fixture ≤ 16,000 chars, truncated" | I | ✅ |
| 15 | S2 | kf "only allowlisted paths…", "64 KB budget", "listing vs content reads" | I | ✅ |
| 16 | S2 | kf/manifests "names only, never values"; it AC-50 | I | ✅ |
| 17 | S2 | kf "symlinked README escaping the clone"; "readContainedFileHead refuses escapes" | I | ✅ |
| 18 | S2 | kf "manifests 14 → 10…"; acc "AC-18 stack union" | I, A | ✅ |
| 19 | S2, S6 | mg "cycle kept as two edges", "≤12 nodes / 20 edges"; acc "AC-19 identical across generations" | I, A | ✅ |
| 20 | S9 | it "replace after two successes" (status complete); mrg "status complete…" | I | ✅ |
| 21 | S9 | svc "ConfigError → zero model calls"; it "no API key…" | I | ✅ |
| 22 | S9 | svc "LLM 500…", "hanging LLM cut by modelTimeoutMs" | I | ✅ |
| 23 | S9 | acc "AC-23: malformed JSON…", "AC-23: wrong shape…" | I, A | ✅ |
| 24 | S6 | mrg "drops ungrounded paths…" | I | ✅ |
| 25 | S6 | mrg "keeps fact order" (reordered notes, `rm -rf /` ignored) | I | ✅ |
| 26 | S6 | mrg "invented scope → null", "at most 3 tasks" | I | ✅ |
| 27 | S6 | mrg "truncates over-long text with ellipsis" | I | ✅ |
| 28 | S3, S6 | acc "AC-47/AC-28 … English"; prm "asks for English" | I, A | ✅ |
| 29 | S6, S10 | cacc "AC-29 skeleton render"; skl "populates fact sections…" | I, A | ✅ |
| 30 | S6, S9 | it "per-index-state reasons"; acc.it "AC-30…"; drv indexReasons per status | I, A | ✅ |
| 31 | S9 | acc/acc.it "AC-4/AC-31 … no clone/index/resync job" | I, A | ✅ |
| 32 | S10 | TourStatusBanner "index reason + Resync"; view "index_partial"; cacc "AC-32…" | I, A | ✅ |
| 33 | S10 | cacc "AC-33 inline error + Retry keeps tour"; view "error keeps tour" | I, A | ✅ |
| 34 | S2, S6 | drv "falls back to key files", "none"; skl "empty repo"; ReadingPathSection "basis none" | I | ✅ |
| 35 | S9 | acc "AC-35 persisted metadata", "AC-35/AC-6 cost_usd null" | I, A | ✅ |
| 36 | S9, S10 | acc "AC-36 stale…" ×2; it "stale after sha change"; banner/view "stale" | I, A | ✅ |
| 37 | S10 | TourHeader "Generated from index of 12,450 files · last refreshed 2h ago" | I | ✅ |
| 38 | S10 | TourHeader "4,800 tokens · $0.01" / "· —"; view "~5,000 tokens" | I | ✅ |
| 39 | S10 | cacc "AC-39 empty state title, body, CTA" | A | ✅ (icon not asserted — nit) |
| 40 | S8 | cacc "AC-40 five cards, fixed order, icons, toggle" | A | ✅ |
| 41 | S4 | app-shell helpers.test "repo tour → onboarding-tour", "wizard not mapped"; cacc "AC-41" | I, A | ✅ |
| 42 | S8 | TourToc "links to each anchor and scrolls" | I | ✅ (P3; in-view highlight only via `aria-current` — jsdom has no IntersectionObserver) |
| 43 | S8 | CriticalPathsSection "Open → GitHub blob, new tab"; cacc "AC-43 default branch" | I, A | ✅ |
| 44 | S8 | HowToRunSection "copies, shows Copied"; cacc "AC-44 ≥1.5 s" | I, A | ✅ |
| 45 | S8 | ShareLinkButton "copies + toast", "readonly field fallback" | I | ✅ |
| 46 | S10 | TourHeader "Regenerate disabled while regenerating"; view "regenerating keeps tour" | I | ✅ |
| 47 | S3, S6 | prm "wraps every repo-derived value as untrusted"; acc "AC-47/AC-28" | I, A | ✅ |
| 48 | S8 | TourMarkdown "no script, img or anchor for hostile markdown" | I, F | ✅ |
| 49 | S9 | it "foreign/unknown repo → identical 404, zero facade calls"; svc "NotFound, facade untouched" | I | ✅ |
| 50 | S9 | it "AC-50: no secret values in logs, JSON or prompt"; skl "never carries env values" | I | ✅ |

## Open rows before merge

None. Non-blocking notes:
- AC-39 icon and AC-42 in-view highlight are only partially asserted (jsdom limits; P3/nit).
- Integration lane has two pre-existing flakes unrelated to this feature (`reviews.it.test.ts` anthropic timeout — reproduced on base `d0964e7`; `skills.it.test.ts` `skills_meta`) — see `server/INSIGHTS.md`. Final gate run is fully green.
- Cross-model review used Claude Sonnet 5.5 (local Codex CLI broken: missing native binary).
