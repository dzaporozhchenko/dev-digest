# Notes: Smart Diff (L04)

Companion to `docs/plans/L04-smart-diff.md`. Source of truth for the task: user spec (P1/P2/P3).

## 1. Spec pointers vs reality (verified 2026-12-02)

| Spec pointer | Reality |
|---|---|
| `SmartDiff` in both `brief.ts` | True; `server/.../contracts/brief.ts:80-113` and client copy are **byte-identical** (`diff -r` of the vendor dirs shows drift only in `adapters.ts`, `eval-ci.ts`, `knowledge.ts`, `productionize.ts`, `trace.ts`). |
| `SmartDiffResponse` in `review-api.ts` | True, `:69-71`, alias of `SmartDiff`, in both copies. No server code uses it yet. |
| `SmartDiffRole` consumers | None besides `brief.ts` (also embedded in `PrBrief.smart_diff`); widening the enum is safe. |
| diff-viewer `FileCard/constants/helpers/comments/CodeLine` | True, `client/src/components/diff-viewer/`. Also `OutdatedComments`, `CommentThreadView`, `InlineComposer`. Strings use namespace **`shell`** (`diffViewer.*`), not `prReview`. |
| `AUTO_EXPAND_MAX_LINES` | `constants.ts`, 200. FileCard reads it only in the `useState` initializer. |
| `keysForLine` / `partitionThreads` | True (`comments.ts:62-106`), but `partitionThreads` is typed to `CommentThread` → plan adds a generic `partitionByKey<T>` and makes `partitionThreads` delegate (no signature change). |
| `DiffTab` | `_components/DiffTab/DiffTab.tsx`; has **no** test, **hardcoded** English strings ("Files changed · N files", "Show/Hide comments"). Toggle shown only when `commentCount > 0`, starts hidden. |
| `FindingCard` | `_components/FindingCard/`; header click toggles `expanded` (gives P3 "collapse to one line" for free with `defaultExpanded`). Accept/Dismiss are inside the expanded body. Uses `prReview` namespace. |
| `usePrReviews` / `useFindingAction` | True, `lib/hooks/reviews.ts:51-57,139-161`. `useFindingAction` invalidates `["reviews", prId]` only when `prId` is passed in variables. |
| `SEV` / `SeverityBadge` in `Badge.tsx` | **`SEV` lives in `vendor/ui/primitives/tokens.ts:6-14`**; `Badge.tsx` imports it. Both exported from the `@devdigest/ui` barrel. `SEV.label` is "Critical/Warning/Suggestion" — the "blocker" word is not there, so labels go to `prReview.json`. |
| `prReview.json` `smartDiff` keys | `coreLabel`, `wiringLabel`, `boilerplateLabel`, `largeTitle`, `largeBody`, `filesCount`, `findingLines`, `groupedByRole`. `testsLabel`/`docsLabel` missing as expected. |
| GitHub-comment visibility toggle | `DiffTab` `showComments` state → `DiffCommentApi.showComments`; consumed by `CodeLine` and `FileCard` (OutdatedComments). |
| Review refresh after a run | Only `FindingsTab`'s `onRunDone` calls `refetchReviews()` (page.tsx). On the diff tab nothing refreshes → plan adds a page-level effect on `reviewRunning` true→false. `usePrActiveRuns` polls every 4 s while running, so the transition is observed. |
| Server data | `GET /pulls/:id` refreshes `pr_files` (delete+insert) from GitHub, else serves persisted. `pr_files` has a random uuid PK and no order column → DB order ≠ GitHub order; hence the client keeps GitHub order from `pr.files`. |
| Test location | Server tests live in `server/test/*.test.ts` (not colocated). |

## 2. Classifier rules (decision; normalized posix path `p`, basename `b`)

Order = priority; first match wins; fallback `core`.
1. **boilerplate**: `b` ends `.lock`; `b ∈ {pnpm-lock.yaml, package-lock.json, yarn.lock}`; segment `dist/` or `build/` anywhere (`(^|/)(dist|build)/`); segment `__snapshots__/`; `b` ends `.snap`; `b` contains `.generated.`; `b` ends `.min.js`.
2. **tests**: `b` matches `\.(test|spec)\.[cm]?[jt]sx?$` (covers `.test.ts(x)`, `.it.test.ts`, `.spec.ts`); segment `test/`, `tests/`, `__tests__/`, `e2e/` anywhere.
3. **wiring**: `b ∈ {index.ts, index.js}` (also `.tsx/.mjs/.cjs` — decision, pinned); `b` contains `.config.`; `b` matches `^tsconfig.*\.json$`; `b` starts `.eslintrc`; `b` starts `.env`; `b` matches `^docker-compose.*\.ya?ml$`; path starts `.github/` or `.claude/`.
4. **docs**: `b` ends `.md`/`.mdx`; path starts `docs/`; `b` starts `README`/`CHANGELOG` (case-insensitive); `b` is `LICENSE*`.
5. **core**: everything else.

Table rows to include (beyond 2 per rule): `src/__tests__/__snapshots__/x.snap`→boilerplate; `.claude/skills/security/SKILL.md`→wiring; `e2e/README.md`→tests (spec order kept, consciously — e2e docs live with the suite); `server/src/modules/reviews/service.ts`→core; `client/src/lib/hooks/index.ts`→wiring; `server/src/db/migrations/0001_x.sql`→core (conscious: migrations are reviewed); `agent-runner/dist/index.js`→boilerplate; `server/test/foo.it.test.ts`→tests; `docker-compose.yml`→wiring; `docs/plans/x.md`→docs; `CHANGELOG.md`→docs; `.env.example`→wiring; `./src/a.ts` and `src\\a.ts`→core (normalization).

Patterns are anchored and linear (no nested quantifiers) to avoid ReDoS on untrusted paths.

## 3. Key decisions

- **Grouping via the route, not a client classifier.** Client cannot value-import `@devdigest/shared` (`client/INSIGHTS.md` 2026-11-28: NodeNext `.js` specifiers break `next build`), there is no client alias to server code, and a copy would duplicate the rule table across packages. The route is cheap (DB-only), so the client calls it. reviewer-core as a home was rejected: it would add a client→reviewer-core edge (CI `paths:` change) for one function, and L08's pre-prompt filter will run in the server's run-executor anyway.
- **Findings on the client come from `usePrReviews`, not from `finding_lines`.** Cards need full records (title/rationale/ids for Accept/Dismiss); `usePrReviews` is already cached and invalidated by `useFindingAction`/`useRunReview`, so live update needs no extra invalidation of `["smart-diff",…]`. Route `finding_lines` still filled for contract completeness and L08/brief reuse.
- **"Latest review" = newest `kind:'review'` per `agent_id`.** A "Run all" produces one review per agent; showing all historic reruns would duplicate findings. Implemented in both server helper and client helper (5 lines each) — accepted small duplication; documented for the architecture reviewer.
- **All findings count** (incl. accepted/dismissed — the card renders them muted). Indicator semantics: file has ≥1 finding of the latest reviews.
- **No module `repository.ts`.** The module owns no tables; `server/CLAUDE.md`: "Cross-module data access goes through shared repositories on the container (`container.reviewRepo`)".
- **FindingCard via render-prop.** `src/components/diff-viewer` is cross-route and must not import a route's `_components`; DiffTab supplies `renderFinding`. Labels also come via the API so diff-viewer stays namespace-agnostic and all new strings live in `prReview.smartDiff` (P3).
- **Stripe + severity label always visible; cards follow the toggle.** The toggle hides "comments"; line markers are not comments.
- **`useSmartDiff` key includes `headSha`** so a new push re-fetches roles; unknown paths fall back to `core`.
- **Original order** = `pr.files` order (GitHub). The prototype sorts by path there; the user spec says "звичний порядок GitHub" → spec wins.

## 4. Proposed strings (`prReview.smartDiff`)

`testsLabel` "Tests", `docsLabel` "Docs", `smartOrder` "Smart order", `originalOrder` "Original order", `filesWithFindings` "{count} file(s) with findings", `fileHasFindings` "Has findings", `showComments` "Show comments ({count})", `hideComments` "Hide comments ({count})", `unanchoredTitle` "{count} finding(s) outside the shown diff", `noReviewYet` "No review has run yet — run one to see findings in the diff.", `sevBlocker` "blocker", `sevWarning` "warning", `sevSuggestion` "suggestion". Existing `filesCount` "{count} files" reused.

## 5. Design prototype (decoded `diff.jsx` from the standalone HTML bundle)

- Toolbar: "N files · +A −D" left; right a segmented control `Smart order | Original order` (bg-surface pill, active = bg-elevated). Map to two `Button kind="ghost" size="sm" active`.
- Group header: `position: sticky; top: 0`, 8×8 rounded-2 colour square (core `--accent`, wiring `--warn`, boilerplate `--text-muted`), bold label, muted description, right-aligned "N files". No finding count in prototype — spec adds "● N" before "N files". Proposed colours for new roles: tests `--sugg`, docs `--info`.
- File card: 6×6 round dot `var(--crit)` right after the path, title "n finding(s)"; stats right.
- Code line with finding: absolute 3px left stripe `SEV[sev].c`; right side SEV icon (11px) + "blocker" for CRITICAL else lowercase severity, `fontSize 10.5`, weight 600, colour `SEV.c`.
- Prototype has no inline finding comment; spec asks for FindingCard under the line.
- Not confirmed: dark/light specifics, exact spacing tokens (prototype uses raw px — reuse existing `styles.ts` values).

## 6. INSIGHTS applied

- `client/INSIGHTS.md` — value import from shared breaks `next build` → route-based grouping; `SEV` via `@devdigest/ui`.
- `client/INSIGHTS.md` — `borderColor` + `borderLeft*` conflict → stripe is a separate absolute `<span>`; don't touch FindingCard styles.
- `client/INSIGHTS.md` — stable mock `data` → SmartDiffView is presentational (no hook mocks); any hook mock uses hoisted constants.
- `client/INSIGHTS.md` — `Tabs` submits forms → not using `Tabs` for the order toggle (Buttons instead).
- `server/INSIGHTS.md` — JobRunner retry → not applicable (no job; synchronous DB read).
- Root `INSIGHTS.md` — install client with `npx pnpm@10`; server typecheck needs `reviewer-core` deps.

## 7. Risks

- `pr_files` empty/stale if `GET /pulls/:id` never succeeded for this PR → route returns 5 empty groups; client falls back to `core` for unknown paths so no file disappears.
- Findings whose `file` is not in `pr.files` (renamed path) are not shown in the diff — still on Agent runs. Acceptable; mention in PR.
- Large PRs: FileCard per group keeps existing lazy expand behaviour; no extra cost.
- Sticky header inside `<main overflow:auto>` (`vendor/ui/shell/AppFrame.tsx:29`) works with `top: 0`; needs an opaque background (`--bg-primary`) and `zIndex: 1`.

## 6. Post-review correction: align with the prototype (2026-12-02)

User review found the UI diverged from `diff.jsx`. Fixed to match it:
- Toolbar: "N files · +A −D" (PR totals) left, **segmented** Smart/Original switch right
  (bg-surface pill, active segment bg-elevated, `aria-pressed`) — replaces two ghost Buttons.
- Section title "Reviewer-ordered diff" (`smartDiff.sectionTitle`).
- Group header: no chevron, not collapsible; marker + label ("Core logic") + muted role
  description (`smartDiff.<role>Desc`) + "● N" + "N files", prototype font sizes.
- docs/boilerplate: group always shown, their **file cards** start collapsed (prototype
  semantics) — supersedes the Q3 "collapse the whole group" default.
- File card: finding dot sits right after the path (path no longer `flex: 1`).
- Not adopted: the "summary" badge / "What this does" row — needs `pseudocode_summary`, an LLM
  output, which P2 rules out for this view.

## 7. Groups are accordions (user screenshots, 2026-12-02)

Supersedes the "not collapsible" bullet of §6. Each role group header is an accordion
(chevron before the marker, click / Enter / Space, `aria-expanded`); docs and boilerplate
start collapsed, the rest open; "● N" and "N files" stay visible when collapsed; empty
groups are dimmed and not expandable. Inside a collapsed-by-default group, file cards start
collapsed unless they carry findings (prototype rule `open = finding_lines.length > 0`).
