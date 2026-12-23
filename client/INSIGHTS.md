# Engineering Insights — `@devdigest/web`

**Contract.** Append-only, hard-won findings only. Add a line here only if a competent
engineer who has already read `CLAUDE.md` and `README.md` would do something *different*
tomorrow because of it. Already stated in `CLAUDE.md`, a README, or library docs → it does
not belong here. Max 3 new entries per session; **zero is the normal outcome.** Never edit
or delete an existing entry — correct one by appending a `Supersedes:` entry. Newest wins.

**Scope:** Next.js App Router, React 19, TanStack Query, Tailwind 4, the vendored UI system, i18n namespaces.

**Format:** `- **Claim.** Mechanism + evidence + what to do. <path> · YYYY-MM-DD`

**Rules:** `.claude/skills/engineering-insights/SKILL.md`

---

## What Doesn't Work

_Approaches that looked right and failed, with the reason. The highest-value section._

- **Never pair `borderColor`/`borderWidth` with a `borderLeft*` accent in inline styles.**
  They are shorthands for all four sides, so a rerender that changes one logs "Updating a
  style property during rerender (borderColor) when a conflicting property is set
  (borderLeftColor)" — the Next dev overlay shows it as a Console Error. `FindingCard` hit
  this when the `FindingsPanel` severity filter moved focus between cards; a `console.error`
  spy in `FindingsPanel.test.tsx` now guards it. Write every side's longhand explicitly.
  `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/styles.ts` · 2026-11-22
- **Only `import type` from `@devdigest/shared` in the client — a value import breaks
  `next build`.** The mirror's barrel uses NodeNext `.js` specifiers
  (`./contracts/findings.js`) that webpack can't resolve, so `Module not found` appears
  only at build time: `pnpm typecheck` and vitest both pass. Type imports are erased so
  they never hit the bundler. Copy small runtime constants locally (with a "mirrors"
  comment) instead. `client/src/app/skills/_components/SkillForm/constants.ts` · 2026-11-28
- **Hook mocks for `SkillsTab` must return a stable `data` reference, never `data: []`
  inline.** `SkillsTab` memoizes on `linksQ.data` and resets its draft in an effect, so a
  fresh array per render loops forever; vitest reports only "Worker exited unexpectedly"
  with a V8 OOM stack, no failing assertion. Hoist the query result into a constant inside
  the `vi.mock` factory. `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.test.tsx` · 2026-11-28

- **`@devdigest/ui` `Tabs` submits any `<form>` it sits in.** Its `<button>`s have no
  `type="button"`, so a tab click is a submit: in `SkillForm` the Body "Preview" tab saved
  the skill and closed the Conventions skill modal. Wrap `Tabs` in
  `<span onClickCapture={(e) => e.preventDefault()}>` (the tab's onClick still runs) or keep
  it outside the form; `SkillForm.test.tsx` guards this.
  `client/src/app/skills/_components/SkillForm/SkillForm.tsx` · 2026-11-28

- **A `<button>` inside a `<label>` cannot be unchecked in Safari unless its click calls
  `preventDefault()`.** WebKit re-dispatches the click via the label after React has re-rendered,
  so a checked `@devdigest/ui` `Checkbox` flipped straight back on. Chrome and jsdom never show
  it, so neither tests nor agent-browser catch it. Reproduce with Playwright WebKit
  (`npx playwright install webkit`); the fix lives in `Checkbox` itself.
  `client/src/vendor/ui/kit/Checkbox.tsx` · 2026-12-23

## What Works

_Non-obvious approaches that succeeded where the obvious one didn't._

_(none yet)_

## Codebase Patterns

_Structural facts about this code that are not written down elsewhere._

- **The sidebar is `NAV` in vendored `src/vendor/ui/nav.ts` (do-not-touch), so a new page
  cannot get a sidebar link without a design-system change.** The Project Context page
  (`/repos/:repoId/context`) is reachable via a command-palette entry added in
  `components/app-shell/hooks/useShellCommands.ts` instead; it guards on `id` so it disappears
  once `NAV` gains a `context` item. Ask before editing `nav.ts`.
  `client/src/components/app-shell/hooks/useShellCommands.ts` · 2026-12-13
- **Supersedes the entry above: `NAV` now has a `context` item (user-approved vendor edit).**
  The palette fallback in `useShellCommands.ts` is skipped by its `id` guard; a further new
  page still needs an explicit OK before touching `src/vendor/ui/nav.ts`.
  `client/src/vendor/ui/nav.ts` · 2026-12-13

_(none yet)_

## Tool & Library Notes

_Where a tool or library behaved differently from its documentation **in this repo**.
Not a summary of docs._

_(none yet)_

## Recurring Errors & Fixes

_Error string → cause → fix. Only errors seen more than once, or whose cause was
non-obvious._

_(none yet)_

## Open Questions

_What we don't know yet, phrased so a future session can answer it. When one is answered,
append the answer as an entry in the section above and append `Answered:` here._

_(none yet)_
