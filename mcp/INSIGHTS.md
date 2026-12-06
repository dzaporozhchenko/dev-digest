# Engineering Insights — `@devdigest/mcp`

**Contract.** Append-only, hard-won findings only. Add a line here only if a competent
engineer who has already read `CLAUDE.md` and `README.md` would do something *different*
tomorrow because of it. Already stated in `CLAUDE.md`, a README, or library docs → it does
not belong here. Max 3 new entries per session; **zero is the normal outcome.** Never edit
or delete an existing entry — correct one by appending a `Supersedes:` entry. Newest wins.

**Scope:** MCP SDK v2 behavior, type stripping, the shared-types alias and zod v3/v4 resolution, stdio transport.

**Format:** `- **Claim.** Mechanism + evidence + what to do. <path> · YYYY-MM-DD`

**Rules:** `.claude/skills/engineering-insights/SKILL.md`

---

## What Doesn't Work

_Approaches that looked right and failed, with the reason. The highest-value section._

- **Typecheck fails in a fresh checkout unless `server/node_modules` exists, and mapping
  `zod` globally in `tsconfig.json` `paths` does not fix it.** `@devdigest/shared` is
  aliased to `../server/src/vendor/shared`, whose files `import 'zod'` (v3); TypeScript
  resolves that by file location, i.e. from `server/node_modules`. This package's own `zod`
  is v4, so mapping `zod` to either copy breaks the other side. Install server deps first
  (`cd server && pnpm install`) — `scripts/gates.sh` and `mcp.yml` both do. `mcp/tsconfig.json`,
  `scripts/gates.sh` (mcp case) · 2026-12-06

## What Works

_Non-obvious approaches that succeeded where the obvious one didn't._

_(none yet)_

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
