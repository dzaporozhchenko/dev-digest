# Engineering Insights — `@devdigest/reviewer-core`

**Contract.** Append-only, hard-won findings only. Add a line here only if a competent
engineer who has already read `CLAUDE.md` and `README.md` would do something *different*
tomorrow because of it. Already stated in `CLAUDE.md`, a README, or library docs → it does
not belong here. Max 3 new entries per session; **zero is the normal outcome.** Never edit
or delete an existing entry — correct one by appending a `Supersedes:` entry. Newest wins.

**Scope:** Prompt assembly, grounding, structured LLM output, map-reduce, observed model behaviour.

**Format:** `- **Claim.** Mechanism + evidence + what to do. <path> · YYYY-MM-DD`

**Rules:** `.claude/skills/engineering-insights/SKILL.md`

---

## What Doesn't Work

_Approaches that looked right and failed, with the reason. The highest-value section._

_(none yet)_

## What Works

_Non-obvious approaches that succeeded where the obvious one didn't._

- **A path label on the fence is not enough for the model to cite the document — the trusted
  guidance must demand the path verbatim.** With `<untrusted source="docs/architecture.md">`
  and "cite the document by its source path", deepseek-v4-flash (General Reviewer) flagged the
  `api/ → db/` violation but cited only "INV-1"; after rewording to "the rationale MUST name that
  document by its exact source path … an invariant id alone is not enough" the same run cited
  `docs/architecture.md`. Keep that wording when touching `PROJECT_CONTEXT_GUIDANCE`.
  `reviewer-core/src/prompt.ts` · 2026-12-13

## Codebase Patterns

_Structural facts about this code that are not written down elsewhere._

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
