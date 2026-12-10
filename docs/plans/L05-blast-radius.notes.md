# Notes: L05 Blast radius

Supporting rationale for `docs/plans/L05-blast-radius.md`. Read a section when a step points to it.

## §1 Facts verified in the code

- **Facade paths** (`server/src/modules/repo-intel/service.ts`):
  - `getBlastRadius` (220) first tries `tryPersistentBlast` (315). That path only works when `repoIntelEnabled` is on and files are non-empty.
  - The persistent path reads only Postgres: `getSymbolRows`, `getResolvedCallers`, `getFileFacts`. There is no AST parse and no import-graph build. That covers P2 "reading the ready index".
  - The fallback (233-283) calls `container.codeIndex.symbols/references` and `readClone` + `extractEndpoints`. That is a scan of the clone. So the route log must tell the two paths apart. `degraded === false` means `persistent_index`; anything else means `fallback_scan`.
- **`partial` index**: `tryPersistentBlast` accepts `status === 'partial'` and returns `degraded: false`. The facade does not report `index_partial` on its own. This is why the service also calls `getIndexState` (a cheap read of `repo_index_state`, not a recompute).
- **Caller cap**: `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` (386) is applied to the whole sorted list, not per symbol, even though the constant's doc says "per changed symbol". Q1 keeps this as is. The UI shows `limits.max_callers_per_symbol` from the response.
- **Facade de-dup**: the key is `file|enclosing|viaSymbol`, so two call sites inside the same function collapse into one row. The `line` is a representative line.
- **`viaSymbol` is a name only**: if two changed files declare the same name, the facade's callers cannot tell them apart. The mapper groups by name. Each group's declaring files are the set of `changedSymbols.file` with that name, and the guard uses that set.
- `BFS_DEPTH` is used only by `getCriticalPaths`, not by blast. It is shown under `limits` as information only.
- **Existing PR-reading code**: `container.reviewRepo.getPull(workspaceId, prId)` enforces tenancy. `getRepo(repoId)` gives `fullName`. `getPrFiles(prId)` gives the paths.
- **Response schema**: smart-diff declares `response: {200: Schema}` and the zod serializer validates it. The plan adds an explicit `BlastRadiusResponse.parse` in the service so the contract check can be unit-tested without Fastify.
- **`POST /repos/:id/resync`** (`repo-intel/routes.ts:46-66`) calls `getContext` but never checks that the repo belongs to the workspace. It always answers 202. This is not in scope; it is passed to the security reviewer.
- **The `index-state` and `resync` hooks already exist** (`client/src/lib/hooks/repo-intel.ts`), but nothing in `src/app` uses them. Our card is their first consumer.

## §2 Insights taken into account

| Entry | Effect on the plan |
|---|---|
| client: `import type` only from shared | S6, S8 and S9 must not import zod schemas into the client. Shapes are mirrored. |
| client: `Tabs` submit / `type="button"` | S8 and S9 use plain `button type="button"` for the segmented control and the tree rows. |
| client: stable `data` in hook mocks | Tests S8–S11 hoist fixtures to constants. |
| client: `borderColor` + `borderLeft*` | Styles in S8 and S11 write out each side's longhand. |
| root: decode the design and compare it to a screenshot | The plan points at `blast.jsx` for sizes and labels (segmented `padding 3px 10px`, `fontSize 11.5`, tree indent 18px). |
| server: it-test inserts `running` rows after `buildApp` | Not relevant; no runs involved. |
| server: `skills_meta` flake | If the it-lane fails, rerun `gates.sh` before debugging. |
| mcp: typecheck needs `server/node_modules` | Use `gates.sh mcp`, which installs deps itself. |

## §3 `resolveDegraded` rules (S2)

Input: `result: BlastResult`, `state: IndexState`, `flagOn: boolean`. Output: `{degraded, reason}`.
1. `!flagOn` gives `{true, 'flag_off'}`.
2. `result.degraded` is true:
   - if `state.status === 'failed'`, the reason is `'index_failed'`;
   - otherwise it is `state.degradedReason ?? result.reason ?? 'no_data'`.
3. `!result.degraded && state.status === 'partial'` gives `{true, 'index_partial'}`.
4. Otherwise `{false, null}`.

If the PR has no files, the facade returns `no_data`. The UI then shows the empty state together with the badge.

## §4 Shared copies and `adapters.ts`

- `contracts/brief.ts` and `index.ts` are identical in both copies (`diff -r` on 2026-12-07). `adapters.ts` has already drifted: the client copy has no `commitFiles`/`getFileContent`/`sync`/`readFileAt`.
- `GitHubClient` is implemented and used only on the server (octokit, mocks). The client never imports it. The root CLAUDE.md rule "a contract used by both sides" therefore does not apply. The new methods go into the **server copy only**, the same way earlier ones did. This is an assumption to confirm with the architecture reviewer.
- The new `contracts/blast.ts` is used by both the client and MCP (through the server copy), so it goes into both copies.

## §5 Prior PRs: design and alternatives (S11)

- **Choice:** commits-by-path → PRs-for-commit.
  - `GET /repos/{o}/{r}/commits?path=<file>&per_page=N` on the default branch.
  - Then `GET /repos/{o}/{r}/commits/{sha}/pulls`.
  - This finds exactly the PRs whose changes reached those files.
  - Caps: `HISTORY_MAX_FILES=5`, `HISTORY_COMMITS_PER_FILE=10`, `HISTORY_MAX_COMMITS=15`, `HISTORY_MAX_PRS=5`, `HISTORY_BUDGET_MS=8000`. At most about 20 requests.
- **Rejected:**
  - (a) `pulls.list state=closed` + `listFiles` for each PR: about 30+ requests, and it misses older PRs.
  - (b) Local `pull_requests`/`pr_files` tables: zero requests, but only imported PRs (at most 50 recent), and the task says "from GitHub".
  - (c) `git log` on the clone: squash merges do not carry the PR number.
- **Why a separate route:** GitHub latency or failure must not block the fast blast response (a DB read). MCP does not need it. The client caches it separately (`staleTime`). It is a separable last step: it can be dropped without touching S1–S10.
- `notes` in `PrHistoryItem` is required. We set it to `""` (no LLM). The UI does not render empty notes.
- **Optional if it runs long:** if S11 does not fit in time, the UI does not render the accordion (no hook), and the AC13 Prior PRs part is marked as not done. S1–S10 do not depend on it.

## §6 New keys in `blast.json` (S7)

`title` "Blast radius"; `degraded.badge` "Index incomplete"; `reason.flag_off|index_failed|index_partial|repo_too_large|no_data`; `resync` "Resync"; `resyncStarted` "Resync started — refresh in a moment"; `resyncFailed`; `limits` "Up to {max} callers shown"; `legend.symbol|callers|endpoints`; `toggleLabel` "Blast radius view"; `expand`/`collapse` (aria); `empty` "No changed symbols found in this PR."; `loadError`; `history.title` "Prior PRs touching these files"; `history.empty`; `history.overlap` "{count} files overlap".

The existing keys `stat.*`, `view.*`, `callerCount`, `noDownstream`, `graph.*` stay as they are. The `stat.crons` value "cron/jobs" is kept.

## §7 Risks

- **Endpoint strings come from the index** (for example `POST /findings/:id/${action}`, which is a raw template). Render them as text only. Never use them as a `href`.
- **Many endpoints per caller file** (reviews/routes.ts has 8): the chip row wraps (`flexWrap`). That is acceptable.
- **`link_sha`**: caller line numbers come from the index snapshot (`lastIndexedSha`, default branch), not from the PR head. Linking to the head could shift lines. When there is no index, fall back to `head_sha`.
- **Same name in two changed files**: groups merge by name (a facade limitation). The tree shows the name, and `changed_symbols` keeps the file.
- **Fallback path** (no index): `factsByFile` is missing, so per-symbol endpoints are empty. `impacted_endpoints` (a flat list) and `stats.endpoints` still count them, and the degraded badge is shown.

## §8 Demo PR candidate (queried read-only on 2026-12-07)

- `GET /repos` + `index-state`:
  - `dzaporozhchenko/dev-digest` (fd6bac26…, full, 320 files, 23 files with endpoints, 2 with crons);
  - `burnjohn/quick-blog` (full, only 1 file with endpoints);
  - the rest are full, with no endpoints;
  - `acme/payments-api` is `degraded/no_data` (handy for demoing the degraded badge).
- SQL over `pr_files` × `references(decl_file)` × `file_facts` for dev-digest PRs:
  - PR #11 (merged, 56 files): `reviews/service.ts` → 2 caller files with endpoints. Noisy: many other symbols.
  - PR #6 (90 files): `seed.ts` → 6 callers, 5 with endpoints (mostly tests).
  - PR #1: `reviews/service.ts` → 2/2.
  - No small PR exists that changes a shared helper.
- **Best helpers for a new demo PR:**
  - `getContext` in `server/src/modules/_shared/context.ts`: 8 caller files, 7 with endpoints;
  - `isAllowedHost`/`isAllowedOrigin` in `server/src/platform/local-only.ts`: 2/2;
  - `NotFoundError` in `platform/errors.ts`: 7/4.
- **Recommendation:** a 1-file PR in `dzaporozhchenko/dev-digest` that changes the body of `getContext` (for example, a comment plus a small refactor). Import it through the repo's PR list in the UI.
  - The index must stay at main (resync when needed).
  - For the "no callers" case, use any PR in `lukeed/clsx`.
  - For the degraded case, use PR #482 in `acme/payments-api`.

## §9 Rejected options

- **Put `degraded` into `brief.ts` `BlastRadius`**: rejected because it breaks "extend, don't rewrite".
- **Parse the response in the handler, without a response schema**: rejected because schema-first is the rule.
- **Call `getBlastRadius` from the client through two requests (index-state + blast)**: rejected. One request gives one consistent view for the UI and MCP.
- **A graph library (d3/reactflow)**: rejected, because it adds a dependency. A hand-written SVG is enough for 3 columns.
