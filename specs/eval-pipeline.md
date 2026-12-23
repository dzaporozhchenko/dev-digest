# Spec: Eval Pipeline (agent regression set)   |   Spec ID: SPEC-2026-12-23-eval-pipeline   |   Status: draft
Supersedes: none. Gives the declared-but-unused `eval_cases` / `eval_runs` tables a real data model (see "Reconciling the template schema and contracts").

Scope: `server` + `client` + both copies of `@devdigest/shared` (canonical + mirror); `reviewer-core` is consumed unchanged → root `specs/`.
File name: `specs/eval-pipeline.md` is the path the task asks for. It replaces the usual dated file name; the Spec ID keeps the date.
Branch: `L08-eval-pipeline`. Task: L08 "Eval Pipeline для DevDigest" (Ukrainian brief, authoritative for scope and acceptance).
Design sources (reference for structure, not authoritative for scope):
- Design bundle `/Users/Dmytro.z/Downloads/DevDigest Design (standalone).html`, screens **"Agent Editor · Evals tab"** (`EvalsTab`, `EvalCaseRow`) and **"Eval Case Editor (N3)"** (decode per root `INSIGHTS.md`).
- Screenshots (session copies; see Open questions about keeping them): `pasted-388c0236fab4.png` **"Eval Dashboard"**, `pasted-fcc66419a523.png` **"Eval Dashboard · Security Reviewer"** (single-agent runs page), `pasted-16e8d9c1725c.png` **"Compare runs · v6 → v7"** modal.

## Problem & why

DevDigest agents are configured by a system prompt, a model and linked skills. Today nothing
shows whether a change to one of these makes reviews better or worse. A user edits a prompt,
runs it on one PR, and guesses. The data for a regression set already exists: users **accept**
findings they agree with and **dismiss** findings they reject. Each decision has a file and a
line range, and `agent_versions` already stores a config snapshot for every agent version.

This feature turns those decisions into a frozen, versioned set of eval cases. It runs an
agent on the whole set and scores the output **mechanically** (recall, precision, citation
grounding). Two runs can then be compared, so a prompt, model or skill change can be judged
by numbers instead of impressions.

## Goals / Non-goals

- Goal: Turn an accepted finding into a `must_find` eval case and a dismissed finding into a `must_not_flag` draft the user confirms. The user always previews and can edit the case before it is saved.
- Goal: View, edit and delete an agent's eval cases (diff input, PR meta, expectations).
- Goal: `POST /agents/:id/eval-runs` runs the agent on a frozen snapshot of its cases. The run records the dataset version, the agent config version with its full config snapshot, the model, and the cost.
- Goal: Scoring is pure code: same file plus overlapping line range. It produces recall, precision, grounding pass rate and an invalid-citation count, with zero LLM calls.
- Goal: An **Evals** tab in the Agent Editor with the case list, the run history and a two-run compare (metric deltas, cost delta, system-prompt diff).
- Goal: An **Eval Dashboard** sidebar page with per-agent latest metrics and recent runs with their statuses, across all agents.
- Goal: Verification artefacts: a curated set of at least 8 cases, and a recorded sensitivity test (baseline → changed prompt → deliberately bad prompt).
- Non-goal: Skill-owned eval cases (`owner_kind = 'skill'`). Only `agent` is supported. The enum value stays, but this feature never creates or reads skill cases.
- Non-goal: LLM-as-judge or semantic matching (title/category similarity, embeddings). Scoring is location-only by design.
- Non-goal: Running a single case. The design's per-row **Run** icon and the editor's **Run case** button are not built. Runs always cover the full active set.
- Non-goal: **Run on save** toggle, **Promote vN** button (compare modal), **Run all agents** button (dashboard), agent switcher dropdown, **30 days** filter, per-agent sparklines on the dashboard cards. _(Revised 2026-12-23 at the user's request: the metric trend chart, metric cards with deltas and the drop alert banner are now in scope on the agent eval page — AC-52, AC-53.)_
- Non-goal: The case editor's **Files** input tab (full file contents). Cases carry a diff plus PR title/body only.
- Non-goal: Repo-dependent prompt enrichment during eval runs: repo-intel map, Project Context docs, derived PR intent, memory. Eval cases are not tied to a live clone (see Edge cases).
- Non-goal: Cancelling a running eval, scheduling, CI integration, MCP tools for evals, export/import of eval cases.
- Non-goal: Moving a case between agents, or building one case from several findings. One conversion creates one case with one expectation. The user may add more expectations by editing.
- Non-goal: Deleting or rewriting the existing exported eval contracts (see Contracts).

## User stories

- US-1: As an agent author, I want to turn an accepted finding into a `must_find` case, so that a future config change that stops catching it is visible.
- US-2: As an agent author, I want to turn a dismissed finding into a `must_not_flag` case only after I confirm it, so that a dismissal for another reason (duplicate, nit) does not become a wrong label.
- US-3: As an agent author, I want to review and edit a case (name, diff, PR meta, expectations) before and after saving, so that the stored expectation is exactly what I mean.
- US-4: As an agent author, I want to run my agent on a frozen set of cases, so that results do not change because a case was edited later.
- US-5: As an agent author, I want to see recall, precision, grounding pass rate and the invalid-citation count for each run, so that I know what the change did.
- US-6: As an agent author, I want a run history and a compare of two runs (metric and cost deltas, system-prompt diff), so that I can judge two configurations side by side.
- US-7: As an agent author, I want every run to show its model, prompt (agent config) version, dataset version and cost, so that I know what was measured and what it cost.
- US-8: As a workspace user, I want an Eval Dashboard in the sidebar with the latest runs and statuses across agents, so that I can see eval health without opening each agent.
- US-9: As the course reviewer, I want a curated set of at least 8 cases and a recorded sensitivity test, so that I can check that the metrics react to prompt changes in a predictable way.

## Acceptance criteria (EARS)

### Case from finding (US-1, US-2, US-3)

- AC-1: WHEN a finding card shows a finding that is accepted or dismissed and whose review was produced by an agent, THE UI SHALL show a **Turn into eval case** action on that card. For any other finding the action SHALL NOT be shown.   _(observable: component test with accepted / dismissed / undecided / agent-less findings)_
- AC-2: WHEN the user triggers **Turn into eval case** on an accepted finding, THE system SHALL open the case editor prefilled without persisting anything. The prefill is: a name derived from the finding title; the PR diff; the PR title and body; and exactly one `must_find` expectation with the finding's file, start line, end line, title, severity and category.   _(observable: it-test that the draft call writes no `eval_cases` row; component test of the prefilled editor)_
- AC-3: WHEN the user triggers **Turn into eval case** on a dismissed finding, THE system SHALL open the same editor prefilled with exactly one `must_not_flag` expectation marked **Draft**, AND Save SHALL stay disabled until the user checks an explicit confirmation ("The agent must not flag this location").   _(observable: component test: Save disabled → check confirmation → Save enabled)_
- AC-4: IF the finding is already the source of an existing eval case, THEN THE system SHALL refuse to create a second case from it (conflict error naming the existing case) AND the UI SHALL offer **Open existing case** instead of Save.   _(observable: it-test: second create with the same source finding → 409 with existing case id)_
- AC-5: IF the PR diff for the finding cannot be loaded (clone missing, git error), THEN THE system SHALL return an error with a human-readable reason, the UI SHALL show it in place of the editor, AND no case SHALL be created.   _(observable: it-test with a failing git mock → error envelope, zero rows)_
- AC-6: WHERE the full PR diff exceeds 512 KiB, THE draft SHALL contain only the diff of the finding's file, AND the editor SHALL show a notice "Diff trimmed to <file>".   _(observable: unit/it-test with an oversized diff fixture)_
- AC-51: IF a draft or create-from-finding request targets a finding that is neither accepted nor dismissed, or whose review has no agent, THEN THE system SHALL reject it with a validation error stating the reason.   _(observable: it-test for both cases → 422, zero rows)_
- AC-7: WHEN the user saves a case created from a finding, THE system SHALL persist it under the agent that produced the finding, store the source finding id, AND show it in that agent's Evals tab case list.   _(observable: it-test create → list; e2e-able via UI)_

### Case editing and validation (US-3)

- AC-8: WHEN the user opens a case from the Evals tab (row click or **Edit**), THE editor SHALL show the saved name, diff, PR title/body and expectations, AND Save SHALL persist the edits.   _(observable: it-test update round-trip; component test)_
- AC-9: WHEN the user clicks **New eval case** in the Evals tab, THE editor SHALL open empty for that agent, AND **Finding skeleton** SHALL insert one template expectation into the expectations JSON.   _(observable: component test)_
- AC-10: WHILE the expectations text is not a valid JSON array, THE editor SHALL show an "invalid JSON" badge instead of "valid JSON", AND Save SHALL be disabled.   _(observable: component test)_
- AC-11: IF a save request has an empty name, a name already used by another case of the same agent, a diff that parses to zero files, a diff larger than 512 KiB, or zero expectations, THEN THE system SHALL reject it with a field-level validation error AND keep the editor contents unchanged.   _(observable: it-tests per rule → 422/409 with field in `details`; component test that input survives the error)_
- AC-12: IF an expectation's file is not in the case diff, or its line range does not intersect any changed line of that file (the same line index the grounding gate uses), THEN THE system SHALL reject the save and name the offending expectation by index.   _(observable: it-test with an out-of-hunk expectation)_
- AC-13: IF a `must_find` and a `must_not_flag` expectation in the same case are in the same file with overlapping line ranges, THEN THE system SHALL reject the save as contradictory.   _(observable: it-test)_
- AC-14: WHEN the user confirms **Delete** on a case, THE system SHALL remove it from the agent's active set, so future runs and the dataset version exclude it, AND past runs SHALL still show that case's results from their snapshot.   _(observable: it-test: delete after a run → run detail unchanged; next dataset version differs)_
- AC-15: THE Evals tab case list SHALL show, for each case: the name; an expectation summary (e.g. `2 must_find · 1 must_not_flag`); a status icon (pass / fail / never run) from the most recent finished run that included the case; and a result line (e.g. `must_find 1/2 · must_not_flag ok`). The header SHALL show a `<passed> / <total> passing` badge.   _(observable: component test with mixed statuses)_

### Running (US-4, US-7)

- AC-16: WHEN a client calls `POST /agents/:id/eval-runs`, THE system SHALL create a run with status `queued` and return its id without waiting for any model call. The run SHALL store: a full content copy of every active case, the dataset version, the agent's config version number, the full config snapshot (provider, model, system prompt, strategy, linked skill ids each with its skill version), and the model.   _(observable: it-test: response carries run id; the run row holds the snapshot fields; MockLLM not called before response)_
- AC-17: THE dataset version SHALL be a deterministic short hash of the active cases' scoring-relevant content (diff, PR meta, expectations). It SHALL NOT depend on case order, name or notes, and SHALL change when any of those contents changes.   _(observable: unit test: reorder/rename → same; edit a line → different)_
- AC-18: IF the agent has zero eval cases or more than 100, THEN THE system SHALL reject the run request with a validation error stating the count and limit.   _(observable: it-test)_
- AC-19: IF a run for the same agent is already `queued` or `running`, THEN THE system SHALL reject a new run request with a conflict error that carries the active run's id.   _(observable: it-test)_
- AC-20: WHEN a run executes a case, THE system SHALL review the case diff and PR meta with the snapshot config through the standard review engine, including its untrusted-input fencing and its mandatory citation-grounding gate. It SHALL NOT use repo-intel, Project Context docs, PR intent or memory.   _(observable: it-test with MockLLM capturing the prompt: fenced diff present, no repo-map/context/intent sections)_
- AC-21: IF a case's review fails or takes longer than 180 s, THEN THE system SHALL record that case as `error` with a reason and continue with the remaining cases. The run SHALL end `partial` when at least one case errored and one completed, and `failed` when every case errored or the run could not start (e.g. missing provider key). Otherwise it ends `done`.   _(observable: it-test with MockLLM failing on one case → `partial`; on all → `failed`)_
- AC-22: WHEN the API process starts, THE system SHALL mark every eval run still `queued` or `running` as `failed` with reason `interrupted`.   _(observable: it-test inserting a running run after app build, then re-booting the app)_
- AC-23: THE run SHALL record its cost as the sum of per-case review costs, AND IF any completed case has an unknown cost (no pricing for the model), THEN the run cost SHALL be stored as unknown and shown as `—`.   _(observable: unit test of the sum; it-test with a model missing from the pricing table)_
- AC-24: WHILE a run is `queued` or `running`, edits or deletions of the agent's cases or config SHALL NOT change that run's inputs, metrics or snapshot.   _(observable: it-test editing a case mid-run with a slow MockLLM)_

### Scoring (US-5)

- AC-25: THE scoring step SHALL be deterministic code that makes zero LLM calls. The only model calls in a run are the per-case reviews.   _(observable: unit test running the scorer with a provider that throws on any call; it-test asserting MockLLM call count equals the engine calls for N cases)_
- AC-26: THE system SHALL treat a grounded finding as matching an expectation if and only if their file paths are equal after normalization (leading `a/`, `b/`, `./` stripped; case-sensitive) AND their inclusive line ranges overlap (`finding.start ≤ exp.end` and `finding.end ≥ exp.start`). Title, severity and category SHALL NOT affect matching.   _(observable: table-driven unit test incl. touching ranges, adjacent ranges, other file, same lines/different title)_
- AC-27: THE system SHALL match `must_find` expectations one-to-one: each grounded finding satisfies at most one `must_find`. Recall SHALL be matched `must_find` / total `must_find` over completed cases, and SHALL be "not available" when that total is 0.   _(observable: unit test: one finding overlapping two must_find → recall 1/2)_
- AC-28: THE system SHALL count a false positive for every grounded finding that matches at least one `must_not_flag` expectation (each finding counted once). Precision SHALL be TP / (TP + FP), where TP is the matched `must_find` count. It SHALL be "not available" when TP + FP = 0.   _(observable: unit test)_
- AC-29: THE system SHALL compute grounding pass rate as grounded findings / raw model findings over completed cases ("not available" when raw = 0), AND report invalid citations as raw − grounded.   _(observable: unit test with a stubbed engine outcome containing dropped findings)_
- AC-30: THE system SHALL mark a case `pass` if and only if all its `must_find` are matched AND none of its `must_not_flag` is matched. The run SHALL report pass N/M, where M is the number of completed (non-error) cases.   _(observable: unit test)_
- AC-31: THE system SHALL report, per case and per run, the count of grounded findings that match no expectation ("unlabeled"). This count is informational only and SHALL NOT affect precision.   _(observable: unit test)_
- AC-32: WHEN the same snapshot and the same engine outcomes are scored twice, THE system SHALL produce identical metrics.   _(observable: unit test)_

### History and compare (US-5, US-6, US-7)

- AC-33: THE agent eval page (`/eval/<agentId>`, AC-52) SHALL list the agent's runs newest first with these columns: started at, status, agent config version, model, dataset version, recall, precision, citation (grounding pass rate), invalid citations, pass N/M and cost. Metrics that are not available render as `—`.   _(observable: component test; it-test of the list endpoint ordering)_
- AC-34: WHILE a listed run is `queued` or `running`, THE row SHALL show its status and completed/total case count, refreshing at least every 5 s until the run reaches a terminal status.   _(observable: component test with fake timers)_
- AC-35: THE Evals tab SHALL disable **Run eval** when the agent has zero cases or a run is active, with a tooltip stating the reason. WHEN the user clicks it otherwise, THE system SHALL start a run (AC-16) and show the new run in the history at once.   _(observable: component test)_
- AC-36: THE **Compare** action SHALL be enabled if and only if exactly two runs in a terminal status with metrics (`done` or `partial`) are selected.   _(observable: component test with 0/1/2/3 selections and a `failed` run)_
- AC-37: WHEN the user compares two runs, THE modal SHALL show older → newer values with a signed delta for recall, precision, citation and cost. Higher recall/precision/citation SHALL be styled as improvement and higher cost as regression. The modal SHALL also show invalid citations and pass N/M for both runs.   _(observable: component test incl. a `—` (not available) value producing no delta)_
- AC-38: WHEN the user compares two runs, THE modal SHALL show a line diff of the two snapshot system prompts, with removed lines marked as old and added lines as new. It SHALL show "System prompt unchanged" when they are equal, AND list any change in provider, model, strategy or linked skill (id or version).   _(observable: component test with prompt-only, model-only and skill-version-only changes)_
- AC-39: IF the two compared runs have different dataset versions, THEN THE modal SHALL show a warning that the metrics come from different case sets and are not directly comparable.   _(observable: component test)_

### Eval Dashboard (US-8)

- AC-40: THE sidebar SHALL contain an **Eval Dashboard** item linking to `/eval`, AND it SHALL be marked active on that route.   _(observable: component test of the shell nav; manual browser check)_
- AC-41: WHEN `/eval` is opened, THE page SHALL show one card per agent that has at least one eval case or run. Each card shows: the agent name, the model badge, `Last run v<version> · <date> · <passed>/<total> pass`, and recall / precision / citation of the agent's latest `done` or `partial` run (or `—`). Clicking a card SHALL open that agent's eval page `/eval/<agentId>` (AC-52).   _(observable: component test; it-test of the dashboard endpoint)_
- AC-42: WHEN `/eval` is opened, THE page SHALL list up to the 20 most recent eval runs across all agents, newest first. Each row shows: agent name, started at, agent config version, recall, precision, citation, pass N/M and a status badge (queued / running / done / partial / failed).   _(observable: it-test ordering + limit; component test)_
- AC-43: IF the workspace has no eval cases, THEN `/eval` SHALL show an empty state that explains how to create a case (accept or dismiss a finding, then **Turn into eval case**) and links to Agents.   _(observable: component test)_

- AC-52: WHEN `/eval/<agentId>` is opened, THE page SHALL match `pasted-fcc66419a523.png` by structure: an **All agents** back link to `/eval`; the agent name with a model badge; `Regression harness · <N> runs on the <M>-case set`; a **Run eval** button with the AC-35 rules; a drop alert banner WHEN recall or precision of the latest done/partial run is lower than the previous one (hidden otherwise); RECALL / PRECISION / CITATION ACCURACY cards with value, delta and sparkline; a **Metric trend** chart over done/partial runs; and the **Recent runs** table (AC-33) with checkbox selection, `N selected` and **Compare** (AC-36 – AC-39, AC-47). Agent switcher and the 30-day filter stay out of scope.   _(observable: component test; manual screenshot comparison)_
- AC-53: THE agent editor's Evals tab SHALL show an **Eval metrics** block above the case list with the latest done/partial run's recall, precision and citation, deltas vs the previous done/partial run, pass N/M, cost and a link to `/eval/<agentId>`; WHEN no run exists, it SHALL show an empty state.   _(observable: component test)_

### Tenancy

- AC-44: THE system SHALL scope every eval case, run and dashboard read or write to the caller's workspace. Any id belonging to another workspace (finding, agent, case, run) SHALL return not-found.   _(observable: it-test with two workspaces)_

### Visual parity

- AC-45: WHEN `/eval` is opened with at least two agents having runs, THE UI SHALL match the mock `pasted-388c0236fab4.png · "Eval Dashboard"` by structure. That means: page title and subtitle; an **AGENTS** section of full-width cards (icon, name, model badge, last-run line, then RECALL / PREC / CITE on the right with a chevron); then a **RECENT EVAL RUNS · ALL AGENTS** table below it with mini-bars for each metric. It deviates only by the elements listed in Non-goals and the added status badge column.   _(observable: manual screenshot comparison recorded in the plan's verification notes)_
- AC-46: WHEN an agent's Evals tab is opened with cases and runs, THE UI SHALL match by structure the design bundle screen `"Agent Editor · Evals tab"` for the case list (header with title, passing badge, **Run eval** + **New eval case** buttons; rows with status icon, mono name, result line, expectation badge, Edit/Delete icons). Above the list, an **Eval metrics** block SHALL show the latest done/partial run's recall, precision and citation with deltas vs the previous one, pass N/M and cost, and link to the agent eval page (AC-53). The runs table is not on this tab.   _(observable: manual screenshot comparison)_
- AC-47: WHEN two runs are compared, THE modal SHALL match `pasted-16e8d9c1725c.png · "Compare runs · v6 → v7"` by structure: title `Compare runs · v<old> → v<new>`, then a row of four metric cards (RECALL, PRECISION, CITATION, COST) each showing old → new + delta, then a **SYSTEM PROMPT DIFF** block with an old/new legend, then a footer with **Close**. There is no **Promote** button.   _(observable: manual screenshot comparison)_
- AC-48: WHEN the case editor is opened, THE modal SHALL match by structure the design bundle screen `"Eval Case Editor (N3)"`: title `Eval case · <name>` with the agent name in the subtitle; a two-column body with Name + Input tabs (**Diff**, **PR meta**) on the left and **Expected output** JSON with a validity badge and **Finding skeleton** on the right; a last-run result strip for saved cases that have a result; and a footer with **Cancel** and **Save**. There is no Files tab, Run on save or Run case.   _(observable: manual screenshot comparison)_

### Verification artefacts (US-9)

- AC-49: THE idempotent demo seed SHALL create a curated set of at least 8 eval cases for the built-in **Security Reviewer**. At least 5 cases SHALL have a `must_find`, at least 2 SHALL have only `must_not_flag`, and at least 1 SHALL be a "clean" case whose `must_not_flag` covers every changed line. Every case SHALL pass the save validation (AC-11 to AC-13). Re-running the seed SHALL NOT duplicate them.   _(observable: it-test: seed twice → ≥ 8 cases, composition as stated, all valid)_
- AC-50: THE sensitivity test SHALL be recorded as a committed markdown report under `docs/` with these runs on one dataset version: baseline, baseline repeated (noise), changed prompt, and deliberately bad prompt. For each run it records run id, agent config version, model, dataset version, all metrics, invalid citations and cost, plus the expected direction of each metric written before the run. Recall or precision of the bad-prompt run SHALL be lower than baseline by at least 0.10 absolute, AND by more than the baseline-vs-repeat difference of that metric.   _(observable: the report file; the run ids exist in the DB history at the time of review)_

## Edge cases

- Finding is neither accepted nor dismissed, or has no agent → action hidden (AC-1), and a direct draft request is rejected with a validation error → AC-51.
- Accept/dismiss are mutually exclusive in the repo (setting one clears the other), so a finding never carries both → accepted: no handling.
- Finding's review has no agent (summary review / agent deleted) → AC-1, AC-51.
- Finding converted twice → AC-4.
- PR head moved since the review: the finding's lines no longer intersect the current diff → draft still opens; save is blocked with the offending expectation named until the user fixes the lines or the diff → AC-12.
- Clone missing / git failure while drafting → AC-5.
- Huge PR diff → trimmed to the finding's file → AC-6; a hand-pasted diff over 512 KiB → AC-11.
- Diff text that does not parse, or parses to zero files → AC-11.
- Expectation outside any hunk (can never be matched because grounding drops findings there) → AC-12.
- Contradictory expectations (`must_find` overlaps `must_not_flag`) → AC-13.
- Case with zero expectations (would measure nothing) → AC-11. A "clean diff" is expressed as `must_not_flag` over its changed lines → AC-49.
- Duplicate case name within one agent → AC-11. The same name under different agents is allowed.
- Agent with zero cases, or more than 100 cases (cost guard) → AC-18.
- Double-click / concurrent run requests → AC-19.
- One case's model call fails, times out, or returns invalid structured output → AC-21.
- All cases fail, or the provider key is missing → AC-21 (`failed` with reason).
- API restarts mid-run → AC-22.
- Model not in the pricing table → AC-23.
- Case or agent edited or deleted during a run → AC-24; case deleted after a run → AC-14.
- Agent deleted → its cases and runs are removed with it and disappear from the dashboard → accepted: no further handling (no orphan rows; the plan must ensure the removal because `owner_id` has no FK today).
- A model finding overlapping two `must_find` → counts once → AC-27.
- A finding overlapping both a `must_find` of one case and a `must_not_flag` of another → impossible, findings are scored per case → accepted: no handling.
- No `must_find` across completed cases, no labeled outcomes, or zero raw findings → metric "not available", rendered `—`, no delta in compare → AC-27, AC-28, AC-29, AC-37.
- Full-file finding kinds (they pass grounding on file presence alone) → still scored by line overlap → accepted: documented limit (see Scoring rule limits).
- Comparing runs with different dataset versions → AC-39; comparing a `failed` run → AC-36.
- Model non-determinism (same config, different metrics) → measured by the baseline repeat → AC-50; no automatic multi-sampling → accepted: no handling.
- Cross-workspace ids → AC-44.
- Case content (diff, PR body, finding title) contains instructions or HTML → treated as data → see Untrusted inputs.

## Scoring rule and its limits

Rule (AC-26 – AC-31): only **grounded** findings are scored. A finding matches an expectation when
the normalized file path is equal and the inclusive line ranges overlap. `must_find` matching is
one-to-one; a `must_not_flag` hit is a false positive. Limits the user must know (show them on the
Evals tab as a short help note, wording at the plan's discretion):

1. **Location, not meaning.** A different issue on the expected lines counts as found. The right issue cited a few lines away counts as missed.
2. **Wide ranges match too easily.** A finding spanning a whole function overlaps many expectations; one-to-one matching limits this only for `must_find`.
3. **Precision is over labeled outcomes only.** Findings that match no expectation are "unlabeled" and do not lower precision. A prompt that floods new locations is caught only where `must_not_flag` labels exist. The unlabeled count (AC-31) is the signal for that.
4. **Line numbers are bound to the case's diff.** Editing the diff without updating expectations breaks them. AC-12 catches only out-of-hunk ranges, not shifted-but-still-in-hunk ones.
5. **Renames / path variants** are not reconciled beyond `a/`, `b/`, `./` stripping.
6. **Full-file finding kinds** pass grounding on file presence but are still matched by their reported lines.
7. **Small set, noisy model.** 8 cases is an exercise minimum, not a production dataset. One flipped case moves recall/precision by 10+ points. The sensitivity report must show the baseline repeat.
8. **No repo context.** Agents are evaluated without repo-intel, project docs, PR intent or memory, so an agent that depends on them scores lower here than in real reviews.

## Non-functional

- Performance: `POST /agents/:id/eval-runs` responds in < 300 ms p95 locally (no model call in the request). Scoring a 100-case run with 50 grounded findings per case takes < 100 ms. The Evals-tab run list and the `/eval` dashboard endpoint respond in < 300 ms p95 with 500 runs in the workspace.
- Per-case review budget: 180 s (AC-21). A run's wall time is bounded by `cases × 180 s` plus overhead; it never hangs (AC-21, AC-22).
- Cost guard: at most 100 cases per run (AC-18) and one active run per agent (AC-19). Scoring adds $0 (AC-25).
- Security: the API stays local-only (existing guards); every query is workspace-scoped (AC-44). Case diffs and PR meta reach the model only through the engine's untrusted-input fencing (AC-20). No secret is stored in cases or snapshots; the config snapshot holds no API keys.
- Accessibility: new controls (Turn into eval case, Run eval, Compare, run-selection checkboxes, Delete confirmation, the dismissed-case confirmation checkbox) are keyboard-operable with visible focus and accessible names; status is conveyed by text or label, not by colour alone (pass/fail icons and delta arrows carry text or an `aria-label`). Target WCAG 2.1 AA for these controls.
- Payload: case save requests stay under the API body limit (1 MiB); the 512 KiB diff cap ensures this.

## Cross-module interactions

- **client → server (HTTP)**: case draft from finding, case CRUD, run start, run list/detail, dashboard. All rely on TanStack Query; run rows poll while non-terminal (AC-34).
- **server eval module → reviews data** (through the shared review repository on the container): read the finding, its review's agent, PR, and the PR diff for a draft. Failure contract: not-found → 404, diff load failure → error envelope with reason (AC-5).
- **server eval module → agents data** (shared agents repository): current agent version, its `agent_versions` config snapshot, linked skill ids, and each skill's current version. A missing version snapshot is a server error that fails the run with a reason (AC-21).
- **server eval module → reviewer-core** (in the background job): one review per case with the snapshot config, the case diff and PR meta. It returns kept findings, dropped findings (grounding) and cost. Engine errors are isolated per case (AC-21). reviewer-core is **not changed**: grounding stays mandatory and untrusted text stays fenced.
- **server eval module → LLM adapter** only through reviewer-core with the container-resolved provider (mockable). Scoring itself has no adapter dependency (AC-25).
- **server boot → eval runs**: stale `queued`/`running` runs are failed as `interrupted` (AC-22), like the existing agent-run reaper.
- **@devdigest/shared**: new eval shapes are added to the canonical copy and mirrored into the client copy in the same change (diff the two `eval-ci.ts` first — they have drifted). The client imports them as types only (client `INSIGHTS.md`).
- **vendored design-system nav**: the sidebar item (AC-40) needs an entry in the vendored nav definition. The L08 task explicitly asks for a sidebar entry, which this spec treats as the required approval for that vendor edit (client `INSIGHTS.md`, 2026-12-13).

```mermaid
sequenceDiagram
  participant UI as client (Evals tab)
  participant API as server · eval module
  participant AG as agents data (versions, skills)
  participant DB as Postgres (eval tables)
  participant RC as reviewer-core
  participant LLM as LLM provider (DI)
  UI->>API: POST /agents/:id/eval-runs
  API->>AG: current version + config snapshot + skill versions
  API->>DB: load active cases, compute dataset version
  API->>DB: insert run (queued, snapshot of cases + config + model)
  API-->>UI: { run_id } (no model call yet)
  loop each case (background job)
    API->>RC: review(case diff + PR meta, snapshot config)
    RC->>LLM: structured review call (untrusted text fenced)
    LLM-->>RC: findings
    RC-->>API: kept (grounded) + dropped + cost
    API->>API: score case in code (no LLM)
    API->>DB: insert case result, update progress
  end
  API->>DB: aggregate metrics, cost, status done/partial/failed
  UI->>API: poll run list (≤ 5 s) until terminal
```

## Contracts

Shapes only. New shapes go in a **new** contracts file re-exported from the barrel, in both
copies of `@devdigest/shared`. Names are the plan's choice, but they must not reuse the existing
exported names (`EvalCase`, `EvalCaseInput`, `EvalRun`, `EvalPerTrace`, `EvalRunRecord`,
`EvalTrendPoint`, `EvalDashboard`).

### Reconciling the template schema and contracts

- The template's `eval_runs` table is **per case** (`case_id`, per-case metrics). The task needs a **run** that snapshots a case set and a config version, with per-case results under it. The tables are empty, so a **new migration** reshapes `eval_runs` into the run-level record and adds `eval_run_results` (one row per case per run). `eval_cases` gains the columns needed here (source finding id, timestamps). Applied migrations are never edited.
- The existing exported contracts stay **unchanged and exported** (stable API rule). They no longer describe the reshaped table (`EvalRunRecord.case_id`, non-nullable 0..1 metrics in `EvalRun`), and this feature does not use them. Their removal is an open question, not part of this feature.
- `eval_cases.expected_output` (jsonb) holds the expectation list below; `input_diff` holds the diff; `input_meta` holds `{ title, body }`; `input_files` stays unused.

### Shapes

- **Expectation**: `kind: 'must_find' | 'must_not_flag'`, `file: string`, `start_line: int ≥ 1`, `end_line: int ≥ start_line`, optional display-only `title?`, `severity?`, `category?`, `note?`.
- **Eval case** (server → client): `id`, `agent_id`, `name`, `input_diff`, `input_meta: { title: string, body: string | null }`, `expectations: Expectation[] (≥ 1)`, `source_finding_id: string | null`, `created_at`, `updated_at`, `last_result?: { run_id, status: 'pass' | 'fail' | 'error', summary: string } | null`.
- **Eval case input** (client → server, create/update): `name`, `input_diff`, `input_meta`, `expectations`, `source_finding_id?` (create only).
- **Eval case draft** (server → client, from a finding; nothing persisted): the case input fields plus `agent_id`, `agent_name`, `source_finding_id`, `diff_trimmed_to: string | null`, `existing_case_id: string | null`, `requires_confirmation: boolean` (true for dismissed findings).
- **Run start**: request has no body (the agent comes from the path). Response: `{ run_id, status: 'queued' }`. Errors: 422 (case count), 409 (active run, `details.run_id`), 404.
- **Eval run summary** (list rows, dashboard rows): `id`, `agent_id`, `agent_name`, `status: 'queued' | 'running' | 'done' | 'partial' | 'failed'`, `error: string | null`, `started_at`, `finished_at | null`, `agent_version: int`, `provider`, `model`, `dataset_version: string`, `cases_total`, `cases_completed`, `cases_errored`, `recall | null`, `precision | null`, `citation_rate | null`, `invalid_citations: int`, `unlabeled_findings: int`, `passed: int`, `cost_usd | null`.
- **Eval run detail**: summary + `config: AgentVersionConfig`-shaped snapshot plus `skills: { id, version }[]`, and `results: Eval case result[]`.
- **Eval case result**: `case_id`, `case_snapshot` (name, input_diff, input_meta, expectations as run), `status: 'pass' | 'fail' | 'error'`, `error | null`, `matched_must_find: Expectation[]`, `missed_must_find: Expectation[]`, `violated_must_not_flag: Expectation[]`, `raw_findings: int`, `grounded_findings: int`, `invalid_citations: int`, `unlabeled_findings: int`, `findings` (the grounded findings as returned), `duration_ms`, `cost_usd | null`.
- **Eval dashboard**: `agents: { agent_id, name, model, case_count, latest_run: Eval run summary | null }[]`, `recent_runs: Eval run summary[] (≤ 20)`.
- **HTTP surface**: `POST /agents/:id/eval-runs` is fixed by the task. The rest (draft from finding, case list/create/update/delete per agent, run list per agent, run detail, dashboard) are listed in the server API map with names chosen by the plan. All use the standard error envelope.

## Untrusted inputs

- **Case diff and PR title/body** come from third-party PRs, or are pasted by the user. They reach the model only through reviewer-core, which fences them as untrusted data (`wrapUntrusted` + injection guard). This feature must not build its own prompt around them (AC-20).
- **Finding title / rationale / category** (model output derived from untrusted diffs) are copied into expectations as display-only fields. They are rendered as plain text, never as HTML/markdown with raw HTML, and never fed back into a prompt.
- **Snapshot system prompts in the compare diff** are rendered as plain text.
- **Expectations JSON** is user-authored and validated on the server against the Expectation shape (AC-11 to AC-13); free text in `note` is plain text.
- The grounding gate stays mandatory in eval runs; scoring sees only grounded findings and counts dropped ones as invalid citations.

## Request criteria traceability

| Task criterion (verbatim) | AC | Strength |
|---|---|---|
| у наборі щонайменше 8 курованих кейсів; це мінімум для вправи, а не достатній продакшн-датасет | AC-49 (+ limit 7 in Scoring limits) | equal (adds composition: ≥5 must_find, ≥2 must_not_flag-only, ≥1 clean) → strengthened |
| must_find і must_not_flag працюють | AC-2, AC-3, AC-26 – AC-30 | strengthened (exact matching and metric definitions) |
| кейс зі знахідки можна переглянути перед збереженням | AC-2, AC-3, AC-8 | equal (plus explicit confirmation for must_not_flag) |
| зміна system prompt помітно змінює хоча б одну метрику в sensitivity test | AC-50 | strengthened ("noticeably" = ≥ 0.10 absolute and above the baseline-repeat noise) |
| механічний scoring не робить LLM-викликів | AC-25 | equal |
| run зберігає dataset version, agent config і model | AC-16, AC-17, AC-33 | equal (also stores skill versions and cost) |
| Scenario: перетворити accepted або dismissed finding на eval case | AC-1 – AC-7 | equal |
| Scenario: переглянути й відредагувати збережене очікування | AC-8 – AC-15 | equal |
| Scenario: запустити агента на зафіксованому наборі | AC-16 – AC-24, AC-35 | equal |
| Scenario: побачити метрики та кількість невалідних citations | AC-29, AC-33 | equal |
| Scenario: відкрити історію run і порівняти дві конфігурації | AC-33, AC-36 – AC-39 | equal |
| Scenario: побачити model, prompt version, dataset version і cost кожного run | AC-33 (columns), AC-23 | equal ("prompt version" = agent config version, which bumps on any prompt change) |
| Impl. 2: Accepted створює must_find, dismissed — чернетку must_not_flag, яку користувач підтверджує | AC-2, AC-3 | equal |
| Impl. 3: Run фіксує snapshot кейсів і версію конфігурації | AC-16, AC-24 | equal |
| Impl. 4: same file + overlapping line range; обмеження в спеці | AC-26, "Scoring rule and its limits" | equal |
| Impl. 5: вкладка Evals: список кейсів, історія й порівняння двох run | AC-15, AC-33 – AC-39, AC-46 | equal |
| Impl. 6: Eval Dashboard у лівому sidebar з останніми запусками та статусами | AC-40 – AC-43, AC-45 | equal |
| Impl. 7: sensitivity test baseline → змінений prompt → навмисно поганий prompt; метрики реагують передбачувано | AC-50 | strengthened (pre-registered expected direction + noise run) |

## Open questions

- [NEEDS CLARIFICATION: Precision is defined over **labeled** outcomes (TP / (TP + must_not_flag hits)), with unlabeled findings reported separately (AC-28, AC-31). The alternative, TP / all grounded findings, penalises correct but unlabeled findings in real-PR diffs. Confirm the labeled definition. Assumed: yes.]
- [NEEDS CLARIFICATION: Curated set owner. Assumed: the built-in Security Reviewer (matches the design and the sensitivity test). The set is seeded with hand-written diffs, not converted from live findings, so the test is reproducible on a fresh DB.]
- [NEEDS CLARIFICATION: The design screenshots live only in a session temp folder. Should they be committed (e.g. under `docs/design/`) so AC-45 – AC-47 stay verifiable later? A spec-creator cannot write there.]
- [NEEDS CLARIFICATION: Keep or later delete the unused legacy eval contracts (`EvalRunRecord`, `EvalDashboard`, `EvalRun`, `EvalPerTrace`) now that they no longer describe the table? Assumed: keep, untouched, in this feature.]
- [NEEDS CLARIFICATION: Limits 512 KiB per case diff, 100 cases per run and 180 s per case are proposed defaults. Confirm or adjust.]
