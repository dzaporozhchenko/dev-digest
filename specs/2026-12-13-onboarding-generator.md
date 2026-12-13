# Spec: Onboarding Generator (Onboarding Tour)   |   Spec ID: SPEC-2026-12-13-onboarding-generator   |   Status: draft
Supersedes: none. Replaces the section set of the old, unused onboarding system prompt (`architecture`, `routes_and_apis`, … with LLM-authored mermaid). That prompt must be rewritten to the five sections below and must not ask for diagrams.

Scope: `server` + `client` + both copies of `@devdigest/shared` (canonical + mirror) → root `specs/`.
Milestone: README M5 "Onboarding generator". Design: "Onboarding Tour (N5)" and "Onboarding Tour · empty".

## Problem & why

A developer who is new to a repo that DevDigest already indexes has no guided way in. They
read files in alphabetical order or guess from the README. DevDigest already holds
deterministic knowledge of the repo: the import graph, per-file rank, HTTP endpoint facts,
index state, and the clone. That is enough to write an honest, grounded first-day tour
without reading the whole codebase. The `onboarding` table and the `onboarding`
feature-model entry are already declared but unused, and the sidebar has an
`onboarding-tour` active key waiting for a page. M5 is the milestone that ships this.

## Goals / Non-goals

- Goal: A per-repo, workspace-scoped, generated, **read-only tour** with exactly five sections in a fixed order: Architecture overview, Critical paths, How to run locally, Guided reading path, First tasks.
- Goal: Facts are collected **deterministically**, with no LLM: stack from manifests, top-level structure, HTTP routes, package scripts, and a reading path ordered by import-graph score.
- Goal: Exactly **one** structured LLM call per generation turns the facts into prose and annotations. Every file path the model emits is checked against the facts.
- Goal: The user always gets a tour, never an error page. When the index is degraded or the LLM is unavailable or returns invalid output, the user gets a deterministic skeleton with an honest status and a machine-readable reason.
- Goal: The data sent to the LLM is bounded for any repo size, through top-N caps and a hard character budget.
- Non-goal: The first-run setup wizard at `/onboarding`. It is unrelated and must not change.
- Non-goal: A per-user checklist, progress tracking, or "mark as read" state.
- Non-goal: Public or anonymous sharing. "Share link" copies the local page URL only.
- Non-goal: Editing the tour by hand, or keeping a history of past tours. There is one current tour per repo.
- Non-goal: Cloning, indexing, or resyncing the repo as a side effect of generating a tour.
- Non-goal: Reading full source files, `.env` files, or any value from `.env.example`.
- Non-goal: LLM-authored diagrams (mermaid or otherwise).
- Non-goal: Non-English output and a language setting. No output-language setting exists today (verified in settings: only `feature_models` and API keys), so output is English.
- Non-goal: Turning on file hotness. Hotness is always 0 in the current index (Option B), so today the score equals PageRank. The formula still holds unchanged when hotness is switched on later.
- Non-goal: Building the M1–M8 features this tour might describe.

## Decisions

These resolve every remaining ambiguity. They are authoritative for planning.

- D1 — **Persistence.** Reuse the existing `onboarding` table: one row per repo (PK `repo_id`), the tour document in `json`, and `generated_at`. No schema change is required. Tenancy is enforced through the repo's workspace, because the row has no `workspace_id` of its own. In-flight state comes from the existing jobs mechanism (one job kind for onboarding generation), the same way conventions extraction works.
- D2 — **A failed regenerate keeps the last good tour.** A *good* tour is one whose status is `complete` or `degraded` (the model call succeeded). If a regenerate ends as `skeleton`, and a good tour already exists, the good tour stays and the failed attempt is recorded and shown as a notice. If no good tour exists, the new skeleton replaces whatever was there. A successful regenerate (`complete` or `degraded`) always replaces the previous tour.
- D3 — **Status model.** Tour `status` takes one of three values:
  - `complete`: the index is fully healthy and the model succeeded.
  - `degraded`: the model succeeded, but the index or clone is incomplete.
  - `skeleton`: the model was not used or failed.
  
  `reasons` is a list, because index and LLM reasons can occur together. Index reasons: `no_clone`, `index_missing`, `index_partial`, `index_failed`, `index_disabled`. LLM reasons: `llm_unconfigured`, `llm_failed` (provider error or timeout), `llm_invalid` (schema-invalid after repair).
- D4 — **Index-state mapping.** The repo-intel index-state enum has no `ready` value. The brief's "ready" maps to `full`.

  | Situation | Reason |
  |---|---|
  | `partial` | `index_partial` |
  | `failed` | `index_failed` |
  | Synthesised `degraded` / `no_data`, or no index row | `index_missing` |
  | Repo-intel feature flag off | `index_disabled` |
  | Clone path absent | `no_clone`, which applies alongside any index reason |
- D5 — **Score and tie-breaks.** Reading-path score = `pagerank × (1 + hotness)`, read from the stored file rank. Ties are broken by import in-degree (descending), then by path (ascending, as the last resort only). Junk paths are excluded: tests, configs, declaration files, migrations, fixtures. This is the same exclusion set the rank-driven samples already use.
- D6 — **Model annotates facts; it never selects them.** Which files appear and in what order, in the reading path, critical paths and run steps, is decided by the facts alone. The model only writes prose and per-item text (a description or "why") for items that already exist. It also proposes first tasks, whose `scope` must be grounded.
- D7 — **Critical paths.** Critical paths are rendered as file rows (the design shows rows, not chains). There are at most 6 distinct files. They are taken in order from the top-ranked dependency chains of the import graph, then filled from the top-ranked files. Each row has a deterministic fallback description built from facts, for example "imported by 14 files · declares 3 routes".
- D8 — **Fallback reading path.** When no import graph exists (non-JS/TS repo, empty index), the reading path uses the allowlisted key files that exist (README first, then root manifest, then others). Its `basis` is set to `key_files`. If no key files exist either, the basis is `none` and a placeholder is shown.
- D9 — **How to run.** Steps are derived only from facts:
  - an install command inferred from the lockfile present (pnpm / npm / yarn / other ecosystems' manifest tool);
  - `cp .env.example .env` when that file exists;
  - `docker compose up -d` when a compose file exists;
  - then `dev`, `start`, `test` scripts, in that priority order, for the root manifest first and then other manifests.
  
  There are at most 8 steps. The model may add a note to a step and an intro paragraph. It cannot add commands.
- D10 — **Architecture diagram.** The diagram is built deterministically from the import graph collapsed to module level. A module is a top-level directory, or `top/second` for a top-level directory that contains several packages. The diagram has at most 12 nodes (by summed rank) and at most 20 edges (by edge count). Self-edges are dropped, and module cycles are kept as two directed edges. It is delivered as structured nodes and edges, not as diagram source text.
- D11 — **Model selection.** The model comes from the existing `onboarding` feature-model entry: the workspace override, else the registry default. `llm_unconfigured` means no API key is available for the resolved provider.
- D12 — **Time budgets.**

  | Limit | Value |
  |---|---|
  | Model call timeout | 90 s |
  | Whole-job limit | 150 s |
  | Retries | 0 (one generation = at most one model call, including when the call fails) |
  | A `generating` state older than the job limit | treated as failed, so the user can retry |
- D13 — **Bounds.** Server-side caps that apply to every repo:

  | Item | Cap |
  |---|---|
  | Reading path | ≤ 8 files |
  | Critical paths | ≤ 6 |
  | Routes | ≤ 40 listed, plus a total count |
  | Scripts | ≤ 30 listed, plus a total count |
  | Structure | top-level dirs with file counts, depth 1 (depth 2 only for detected package roots), ≤ 25 entries |
  | Manifests read | ≤ 10 (root first, then shallowest) |
  | Facts block sent to the model | ≤ 16,000 characters |
  
  Any cap that is hit sets `truncated: true` and records totals.
- D14 — **Key-file allowlist and caps.** Only these files are ever read from disk:
  - manifests (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle*`, `Gemfile`, `composer.json`), ≤ 8 KB each;
  - lockfile presence only (never their contents);
  - README head, ≤ 4 KB;
  - `.env.example` / `.env.sample`, **key names only**, ≤ 4 KB scanned;
  - `docker-compose.yml` / `compose.yaml`, ≤ 4 KB;
  - `Makefile`, ≤ 4 KB;
  - CI config (`.github/workflows/*.yml`, first 3 by name), ≤ 4 KB each.
  
  Total read is ≤ 64 KB. Reads must stay inside the clone; symlinks that resolve outside it are skipped.
- D15 — **Route and navigation.**
  - The tour lives at `/repos/:repoId/onboarding`.
  - The sidebar gains an "Onboarding Tour" item (key `onboarding-tour`, icon `Boxes`). This is a one-line addition to the vendored `client/src/vendor/ui/nav.ts`, following the precedent of the Project Context (5c5c014) and Conventions (fc790f4) items; no other vendored UI file changes.
  - The sidebar marks the item active only on the repo-scoped path, never on the first-run wizard `/onboarding`.
  - The design's sticky table of contents links to anchors named by section `kind`.
- D16 — **Open file link.** "Open" leads to `https://github.com/<owner>/<name>/blob/<default_branch>/<path>`. Each path segment is URL-encoded, and the link opens in a new tab with `noopener`.
- D17 — **Share link.** Copies the current tour page URL to the clipboard and confirms with a toast: "Link copied — opens on machines running this DevDigest". If the clipboard is unavailable, the URL is shown in a selectable field instead.
- D18 — **Cost display.**
  - The empty state shows the design's static estimate ("Takes 30–60s and ~5,000 tokens").
  - After generation, the header shows the actual tokens in/out and cost in USD.
  - When the price is unknown, the cost shows as "—" while tokens are still shown.
  - A skeleton shows no usage when no model call was made.
- D19 — **Markdown safety.** All model text is markdown and is rendered with raw HTML disabled and images not loaded. Links in model prose are rendered as plain text, not clickable anchors. Only the deterministic file links (D16) are clickable.
- D20 — **Stale tour.** A tour is stale when the repo's current index commit SHA or indexer version differs from the values the tour records. Staleness only shows a hint with Regenerate; nothing regenerates automatically.
- D21 — **Size caps on model output.**

  | Field | Cap |
  |---|---|
  | Architecture body | ≤ 4,000 chars |
  | Each description, "why" or note | ≤ 240 chars |
  | Intro | ≤ 600 chars |
  | First tasks | exactly up to 3 (extra dropped) |
  | Task title | ≤ 120 chars |
  
  Over-length text is truncated with an ellipsis, not rejected.

## User stories

- US-1: As a developer new to a repo, I want a one-click generated tour of its architecture, critical files, run steps, reading order and starter tasks, so that I can become productive on day one.
- US-2: As that developer, I want the reading order to come from how the code is actually wired (import graph), so that I read the files that matter first.
- US-3: As a user on a large or partly indexed repo, I want the tour to still appear, with an honest note on what is missing and a way to fix it, so that I am never stuck on an error page.
- US-4: As a user without a working LLM provider, I want a factual skeleton tour plus the reason the prose is missing, so that I still get value and know how to fix it.
- US-5: As a user, I want to regenerate the tour when the code moves on, and to see when it is stale, without losing a good tour if the regenerate fails.
- US-6: As a workspace owner, I want repo content treated as untrusted and tours scoped to my workspace, so that a malicious README cannot steer the model or the page, and nobody else's repo leaks.
- US-7: As a user, I want to see what a generation costs (estimate before, actuals after), so that I can control spend.
- US-8: As a user, I want to open referenced files on GitHub, copy run commands, jump between sections, and copy the page link, so that the tour is practical to use.

## Acceptance criteria (EARS)

Priority: **P1** = must ship (core flow, safety, grounding, never-error). **P2** = should ship (lifecycle polish, cost, staleness). **P3** = nice to have (UX affordances).

### Generation lifecycle (US-1, US-5)
- AC-1 (P1): WHEN the user activates "Generate onboarding tour" in the empty state or "Regenerate" on an existing tour, the system shall start one asynchronous generation for that repo and respond within 500 ms with the job id and a `queued` or `running` state.   _(observable: POST returns 202 with `job_id` and `status` before the model call completes; an API test asserts response time)_
- AC-2 (P1): WHILE a generation for a repo is `queued` or `running`, the system shall answer every further start request for that repo with the existing in-flight job, without creating a second job or a second model call.   _(observable: two concurrent POSTs return the same `job_id`; the fake LLM records exactly one call)_
- AC-3 (P1): WHILE a generation is in flight, the tour page shall show a non-blocking "Generating…" indicator, and shall poll the tour state every 2 s until a terminal state, then stop polling.   _(observable: component test with a mocked query sees the indicator, then the rendered tour; no request after the terminal state)_
- AC-4 (P1): The system shall generate a tour only on an explicit start request, and never on page view, index completion, or resync.   _(observable: GET on a repo without a tour returns `state: "none"` and no job is enqueued; indexing a repo enqueues no onboarding job)_
- AC-5 (P1): WHEN a generation finishes with status `complete` or `degraded`, the system shall persist it as the repo's single current tour and replace any previous tour.   _(observable: after two successful generations, exactly one tour exists for the repo and it carries the later `generated_at`)_
- AC-6 (P1): IF a regenerate ends as `skeleton` while a tour with status `complete` or `degraded` already exists, THEN the system shall keep the existing tour and expose the failed attempt (reason and time) alongside it.   _(observable: integration test where the LLM fails on the 2nd run; GET returns the 1st tour unchanged plus `last_attempt.reason = "llm_failed"`; the UI shows the notice "Regenerate failed — showing tour from <date>")_
- AC-7 (P1): IF a generation ends as `skeleton` and no `complete`/`degraded` tour exists, THEN the system shall persist the skeleton as the current tour.   _(observable: first-ever run with no API key yields a persisted tour with `status: "skeleton"`)_
- AC-8 (P2): IF a generation stays `queued`/`running` longer than the 150 s job limit, or the job fails for an unexpected reason (e.g. a database error during fact collection), THEN the system shall report the attempt as failed with an error message, keep any existing tour, and accept a new start request.   _(observable: a stuck job older than the limit lets a new POST create a new job; the UI shows an inline error with a Retry action, not an error page)_
- AC-9 (P1): The system shall make at most one model call per generation, with no automatic retries, including when the call fails.   _(observable: an LLM fake that returns a 500 records exactly one call)_

### Deterministic facts (US-1, US-2, US-3)
- AC-10 (P1): WHEN a generation runs, the system shall collect the facts (stack, top-level structure with file counts, HTTP routes, package scripts, key-file list, import-graph module summary, ranked files) without any model call.   _(observable: with the LLM disabled, the persisted tour still contains a populated `facts_summary`)_
- AC-11 (P1): The system shall order the guided reading path by score = PageRank × (1 + hotness), descending, with ties broken by import in-degree and then by path, and not alphabetically or by date.   _(observable: a fixture graph whose rank order differs from alphabetical order yields the rank order; the all-equal-scores fixture follows the in-degree then path tie-break)_
- AC-12 (P1): The system shall exclude test, config, declaration, migration and fixture files from the reading path and the critical paths.   _(observable: a fixture where `foo.test.ts` has the top rank does not show it)_
- AC-13 (P1): The system shall cap the facts at ≤ 8 reading-path files, ≤ 6 critical-path files, ≤ 40 listed routes, ≤ 30 listed scripts, and ≤ 25 structure entries, and shall record totals and `truncated: true` when any cap is hit.   _(observable: a fixture with 120 routes yields 40 listed, `routes_total: 120`, `truncated: true`)_
- AC-14 (P1): The system shall keep the facts block sent to the model within 16,000 characters, trimming the lowest-priority facts first and recording that truncation in the facts.   _(observable: a unit test on a 3,000-file synthetic fixture asserts the length is ≤ 16,000 and `truncated: true`)_
- AC-15 (P1): The system shall read from disk only the allowlisted key files (manifests, README head, env-example key names, compose file, Makefile, CI config), each within its byte cap and within 64 KB total, and shall never read source files in full.   _(observable: a filesystem spy on a fixture clone shows only allowlisted paths read, each ≤ its cap)_
- AC-16 (P1): The system shall extract only variable names from `.env.example`/`.env.sample`, and shall never read `.env` or any other env file.   _(observable: a fixture `.env.example` with `SECRET=abc123` gives `SECRET` in the facts, and `abc123` appears nowhere in the facts or the prompt)_
- AC-17 (P1): IF a key file path resolves outside the repo clone (for example through a symlink), THEN the system shall skip it.   _(observable: a fixture symlink `README.md → /etc/passwd` is not read; the README is absent from the facts)_
- AC-18 (P2): WHERE a repo has multiple manifests (monorepo), the system shall read at most 10 of them (root first, then by shallowest depth) and aggregate the stack across them, with `truncated: true` if more exist.   _(observable: a fixture with 14 `package.json` files reads 10, and the stack lists the union)_
- AC-19 (P1): The system shall build the architecture diagram from the module-level import graph, with ≤ 12 nodes and ≤ 20 edges, no self-edges, and cycles kept as directed edges, independent of model output.   _(observable: identical diagram data across two generations on the same index, even with different LLM fakes; a cyclic-fixture test shows both A→B and B→A)_

### Model call and grounding (US-1, US-4, US-6)
- AC-20 (P1): WHEN facts are collected and a provider with an API key is configured for the `onboarding` feature model, the system shall make one structured model call whose output is validated against the onboarding output schema.   _(observable: a valid fake response gives `status: "complete"` on a fully indexed repo, with model prose present)_
- AC-21 (P1): IF no API key is configured for the resolved provider, THEN the system shall skip the model call and produce a skeleton with reason `llm_unconfigured`.   _(observable: no LLM call is recorded; `reasons` contains `llm_unconfigured`)_
- AC-22 (P1): IF the model call fails with a provider error or exceeds 90 s, THEN the system shall produce a skeleton with reason `llm_failed`.   _(observable: fakes that throw and that hang both yield `status: "skeleton"`, `llm_failed`)_
- AC-23 (P1): IF the model output still fails schema validation after the standard repair step, THEN the system shall produce a skeleton with reason `llm_invalid`.   _(observable: a fake returning malformed JSON yields `llm_invalid`)_
- AC-24 (P1): The system shall drop every file path in model output that is not present in the collected facts, so that an ungrounded path is neither rendered nor linked.   _(observable: a fake that emits `src/invented.ts` as a critical-path note and as a task scope leaves no trace of that path in the persisted tour)_
- AC-25 (P1): The system shall take the set and order of reading-path files, critical-path files and run-step commands from the facts only, and shall use model output only as per-item text for items already in the facts.   _(observable: a fake that reorders the reading path or adds a command leaves the persisted order and command list identical to the facts)_
- AC-26 (P2): The system shall keep at most 3 first tasks, each with a title, a complexity of `low` or `medium`, and a `scope` that must be a facts path or a top-level directory; otherwise the scope is omitted and the task kept.   _(observable: a fake with 5 tasks, one with an invented scope, yields 3 tasks and the invented scope removed)_
- AC-27 (P2): The system shall truncate model text that exceeds the per-field caps (architecture body 4,000 chars, item text 240, intro 600, title 120) with an ellipsis, rather than rejecting the output.   _(observable: a 10,000-char architecture body is stored at ≤ 4,000 chars and ends with "…")_
- AC-28 (P1): The system shall produce tour text in English.   _(observable: the system prompt instructs English output; no language setting is read)_

### Skeleton and degraded index (US-3, US-4)
- AC-29 (P1): WHILE a tour has status `skeleton`, the system shall still populate the reading path, critical paths (with fact-based descriptions), how-to-run steps and architecture diagram from facts. Prose-only parts (architecture body, first tasks) shall show a clear placeholder that names the reason.   _(observable: the skeleton render shows ranked files, steps and the diagram; the First tasks card shows "Needs the model — <reason>. <next step>", where the next step matches the reason: only `llm_unconfigured` asks to configure a provider; `llm_invalid` suggests Regenerate or another model; `llm_failed` suggests Regenerate)_
- AC-30 (P1): IF the repo has no clone on disk, or its index state is not `full`, THEN the system shall still build the tour from the persisted index data and repo metadata, set status `degraded` (model succeeded) or `skeleton` (model unavailable), and include the matching index reason (`no_clone`, `index_missing`, `index_partial`, `index_failed`, `index_disabled`).   _(observable: integration tests per index state assert `status` and `reasons`)_
- AC-31 (P1): The system shall never clone, index or resync a repo as part of tour generation.   _(observable: a no-clone repo generates with no clone/index/resync job enqueued)_
- AC-32 (P1): WHILE a tour carries an index reason, the tour page shall show an honest status badge naming the reason in plain words, plus a "Resync" action that calls the existing repo resync route.   _(observable: component test where `index_partial` shows the badge "Index partial — tour may miss files" and Resync triggers the resync request)_
- AC-33 (P1): IF the tour page cannot load the tour state (network/API error), THEN the page shall show an inline error with Retry inside the page frame, not a full error page, and shall keep any tour already shown.   _(observable: component test with a failing query renders an inline error state and keeps the sidebar/header)_
- AC-34 (P2): WHERE no import graph exists for the repo (no supported-language files, or empty index), the system shall fill the reading path from existing key files (`basis: "key_files"`), or show a placeholder (`basis: "none"`) when there are none.   _(observable: a Python-only fixture gives a reading path of README, pyproject; an empty repo gives the placeholder)_

### Persistence, staleness, cost (US-5, US-7)
- AC-35 (P2): The system shall record with each tour its `generated_at`, the indexed file count, the index commit SHA and indexer version it was built from, the index status, and the token usage (input, output, cost in USD or null) with model and provider.   _(observable: the persisted tour JSON contains every field; usage is null for a skeleton with no model call)_
- AC-36 (P2): WHEN the repo's current index SHA or indexer version differs from the values the tour records, the tour page shall show a "Stale — index changed since this tour was generated" hint with a Regenerate action.   _(observable: an API test sets a new index SHA, GET returns `stale: true`, and the UI shows the hint)_
- AC-37 (P2): The tour header shall show "Generated from index of N files · last refreshed <relative time>", using the recorded file count and `generated_at`.   _(observable: component test with 12,450 files and a 2-hours-ago timestamp renders "Generated from index of 12,450 files · last refreshed 2h ago")_
- AC-38 (P2): WHEN a tour was produced with a model call, the header shall show the actual tokens and cost. The empty state shall show the static estimate "Takes 30–60s and ~5,000 tokens".   _(observable: component test with tokens 4,100/700 and cost $0.012 shows "4,800 tokens · $0.01"; with a null cost shows "4,800 tokens · —")_

### Tour page UX (US-1, US-8)
- AC-39 (P1): WHILE a repo has no tour and no in-flight generation, the page shall show the empty state: Boxes icon, title "Generate onboarding tour", the design's body text, and a "Generate onboarding tour" CTA.   _(observable: component test)_
- AC-40 (P1): The tour page shall render the five sections in fixed order (Architecture overview, Critical paths, How to run locally, Guided reading path, First tasks), each a collapsible card with its design icon (Boxes, Activity, Command, ListChecks, Target) and all expanded by default.   _(observable: component test asserts order, icons, and that a header click toggles the body)_
- AC-41 (P1): The tour page shall live at `/repos/:repoId/onboarding`, with a sidebar item "Onboarding Tour" that is marked active on that path and not on the first-run wizard `/onboarding`.   _(observable: unit test of the active-key derivation for both paths; the wizard page renders unchanged)_
- AC-42 (P3): The tour page shall show a sticky "On this page" table of contents that links to each section by its `kind` anchor and highlights the section in view.   _(observable: a TOC link click scrolls to the `#critical_paths` anchor)_
- AC-43 (P2): WHEN the user activates "Open" on a critical-path or reading-path file, the system shall open the GitHub blob URL for that path at the repo's default branch in a new tab.   _(observable: the link href equals `https://github.com/acme/api/blob/main/src/server.ts`, with `target=_blank rel=noopener`)_
- AC-44 (P3): WHEN the user activates the copy control on a how-to-run step, the page shall copy that exact command to the clipboard and confirm it visibly for ≥ 1.5 s.   _(observable: component test with a clipboard mock)_
- AC-45 (P3): WHEN the user activates "Share link", the page shall copy the current tour URL to the clipboard and show a toast that states the link works only where this DevDigest runs. IF the clipboard is unavailable, THEN the page shall show the URL in a selectable field.   _(observable: component tests for both branches)_
- AC-46 (P2): WHILE a regenerate is in flight over an existing tour, the page shall keep showing the existing tour and disable Regenerate, with a "Regenerating…" label.   _(observable: component test)_

### Security and tenancy (US-6)
- AC-47 (P1): The system shall wrap all repo-derived text (README head, manifests, compose/Makefile/CI excerpts, env key names, paths, route strings, script commands, repo description) as untrusted data in the prompt, and the system prompt shall instruct the model to treat it as data only.   _(observable: a prompt snapshot test shows every repo-derived block inside the untrusted wrapper)_
- AC-48 (P1): The tour page shall render model markdown with raw HTML disabled, images not loaded, and links shown as non-clickable text.   _(observable: component test where a body with `<script>`, `<img src=x onerror=…>` and `[x](https://evil)` renders no script, image or anchor element)_
- AC-49 (P1): IF a request targets a repo id that does not exist or belongs to another workspace, THEN every onboarding route shall respond 404 without revealing whether the repo exists.   _(observable: an API test with a foreign repo id gives 404 for GET and POST, with identical bodies)_
- AC-50 (P1): The system shall store no API keys or `.env` values in the persisted tour or the logs.   _(observable: a grep over the persisted JSON and the run log of the fixture finds no seeded secret values)_

## Edge cases

- Repo with zero files, or nothing but non-source files → reading path from key files or the placeholder; empty diagram shown as "No import graph available"; status per index reason → AC-34, AC-29, AC-30
- Binary-only repo (no parseable files, no manifests) → `basis: "none"`, how-to-run shows the placeholder "No scripts or manifests found", stack is empty; the model still writes prose from the structure → AC-34, AC-29
- Repo with no HTTP routes → `routes_total: 0`; critical-path descriptions omit route counts; no error → AC-10
- Repo with no package scripts and no lockfile → how-to-run has only the steps that apply (env copy, compose), or the placeholder → AC-29 (D9)
- Monorepo with many manifests → capped at 10, aggregated, truncated flag → AC-18
- Non-JS/TS repo (the indexer parses only JS/TS) → no graph; key-file reading path; stack from pyproject/go.mod/etc. → AC-34, AC-18
- Cyclic imports → PageRank converges; critical chains never revisit a file; the module diagram keeps both directions → AC-19, AC-11
- All scores zero or equal → deterministic tie-break by in-degree, then path → AC-11
- Very large repo (index capped at 5,000 files, may be `partial`) → bounded facts and character budget; `index_partial` badge → AC-13, AC-14, AC-30
- Index state `partial` / `failed` / missing / feature flag off → AC-30, AC-32
- No clone on disk (clone pending, or removed) → no key files read; DB-only facts; `no_clone` → AC-30, AC-31
- No API key / provider error / timeout / invalid JSON → AC-21, AC-22, AC-23
- Model output with invented paths, extra commands, reordering, more than 3 tasks, over-long text → AC-24, AC-25, AC-26, AC-27
- Prompt injection inside README or manifest ("ignore previous instructions…") → wrapped as data; the output still passes grounding and rendering safety → AC-47, AC-48, AC-24
- `.env.example` with real-looking secret values → names only → AC-16
- Symlinked key file escaping the clone → skipped → AC-17
- Oversized README or manifest (e.g. 5 MB) → byte caps → AC-15
- Double click or two tabs starting generation at once → single job → AC-2
- Server restarts during generation (job stuck `running`) → treated as failed after the job limit; retry allowed → AC-8
- Regenerate fails after a good tour exists → good tour kept, failure notice shown → AC-6
- Index refreshed after generation → stale hint → AC-36
- Foreign or unknown repo id → 404 → AC-49
- Clipboard API unavailable (insecure context) → fallback field → AC-45
- Default branch renamed after generation → "Open" links use the repo's *current* default branch at render time → AC-43
- Repo deleted during generation → the tour row cascades away; the job's late write must not recreate it → accepted: no special handling beyond the existing cascade. Planner must ensure the write is conditional on the repo still existing.
- Price unknown for the selected model → cost shown as "—" → AC-38
- GitHub-hosted repos only; a repo with a non-GitHub origin would get wrong "Open" links → accepted: no handling (DevDigest repos are GitHub repos today).

## Non-functional

- **Latency.**

  | Operation | Target |
  |---|---|
  | Start request (POST) | p95 ≤ 500 ms |
  | Read tour (GET) | p95 ≤ 300 ms, for a tour of up to 64 KB of JSON |
  | Deterministic fact collection, index ≤ 5,000 files | p95 ≤ 3 s |
  | Model call | timeout 90 s |
  | Whole job | ≤ 150 s |
  | Typical end-to-end | 30–60 s (design copy) |
- **Cost.**
  - The facts block is ≤ 16,000 characters.
  - Model output is capped at 8,000 output tokens (amended 2026-12-13 from 2,500: reasoning models spend most of the cap on hidden reasoning — a real run used 1,964 of 2,500 and the JSON was truncated → `llm_invalid`).
  - Target total is ≈ 5,000 tokens per generation.
  - There is exactly one model call per generation and no retries.
- **Bounded I/O.**
  - Disk reads total ≤ 64 KB per generation, allowlist only.
  - Persisted tour JSON is ≤ 64 KB.
- **Security.**
  - All repo-derived text is untrusted (see Untrusted inputs).
  - Model markdown is rendered with no raw HTML, no images and no clickable links.
  - The diagram is deterministic data, never model-authored source.
  - Workspace-scoped 404s.
  - No secret values are read or stored.
- **Polling.** The client polls every 2 s only while a job is in flight, and stops on a terminal state or after 180 s. After that it shows "Taking longer than expected" with Retry.
- **Accessibility.** WCAG 2.1 AA for the tour page:
  - Collapsible headers are buttons with `aria-expanded`.
  - The TOC is a `nav` landmark.
  - Copy, Open and Share controls have accessible names.
  - Status badges convey meaning by text, not color alone.
  - The generating indicator uses `aria-live="polite"`.
  - All controls are keyboard-operable.

## Cross-module interactions

Modules involved:

| Module | Role |
|---|---|
| client tour page | UI and polling |
| server onboarding module | new; routes, job and merge |
| repo-intel facade | index state, ranked files, edges, critical chains, endpoint facts |
| repos | repo metadata and clone path; tenancy |
| settings | `onboarding` feature model and API key presence |
| LLM provider | through the structured-output call |
| jobs runner | async execution, in-flight state |
| `@devdigest/shared` | tour contracts, both copies |

```mermaid
sequenceDiagram
    participant UI as Client tour page
    participant API as Onboarding routes
    participant Jobs as Job runner
    participant Gen as Onboarding generator
    participant RI as repoIntel facade
    participant FS as Clone (allowlist reads)
    participant Set as Settings
    participant LLM as LLM provider
    participant DB as onboarding table

    UI->>API: POST /repos/:id/onboarding/generate
    API->>API: resolve workspace, 404 if foreign
    API->>Jobs: return in-flight job, or enqueue one
    API-->>UI: 202 {job_id, status}
    loop every 2s while in flight
        UI->>API: GET /repos/:id/onboarding
        API-->>UI: {state: generating, tour: previous|null}
    end
    Jobs->>Gen: run(repoId)
    Gen->>RI: index state, ranked files, edges, critical chains, endpoint facts
    RI-->>Gen: data, or degraded result (never throws)
    Gen->>FS: allowlisted key files (if clone exists, byte-capped)
    Gen->>Gen: build facts + deterministic skeleton (bounded)
    Gen->>Set: resolve onboarding model + key presence
    alt provider configured
        Gen->>LLM: one structured call (facts wrapped untrusted)
        LLM-->>Gen: output | error | timeout
        Gen->>Gen: validate, ground paths, merge annotations into skeleton
    else no key
        Gen->>Gen: skeleton, reason llm_unconfigured
    end
    Gen->>DB: persist (replace) or keep previous good tour + record attempt
    UI->>API: GET /repos/:id/onboarding
    API-->>UI: {state: ready, tour, stale, last_attempt}
```

Failure contract at each boundary:

| Boundary | Failure behaviour |
|---|---|
| repoIntel facade | Returns degraded results, never throws. A degraded result becomes an index reason. |
| Clone reads | Missing, oversized or escaping files are skipped silently. A missing clone gives `no_clone`. |
| LLM | Any failure becomes a skeleton with an LLM reason. It is never retried and never surfaced as an HTTP error. |
| Unexpected job failure (DB error) | The attempt is marked failed with an error message, and the previous tour is kept (AC-8). |
| GET | Always returns 200 with a state for an accessible repo, and 404 for a foreign or unknown repo. |
| Resync action | Uses the existing `POST /repos/:id/resync`. The tour module does not call indexing itself. |

## Contracts

These are shapes only. They are new contract additions in both `@devdigest/shared` copies, without changes to existing exported shapes. Field names use snake_case, as in existing API contracts.

**`POST /repos/:id/onboarding/generate`**: no body. → `202 { job_id: string, status: "queued" | "running" }`. `404` for a foreign or unknown repo.

**`GET /repos/:id/onboarding`** → `200 OnboardingTourState`. `404` for a foreign or unknown repo.

```
OnboardingTourState {
  state: "none" | "generating" | "ready"
  job: { id: string, status: "queued" | "running", started_at: string | null } | null
  tour: OnboardingTour | null                 // present when a tour is persisted, also while regenerating
  stale: boolean                              // D20; false when tour is null
  last_attempt: {                             // most recent attempt that did NOT replace the tour
    at: string,
    outcome: "skeleton_kept_previous" | "failed",
    reason: OnboardingReason | null,
    message: string | null
  } | null
}

OnboardingTour {
  schema_version: 1
  repo_id: string
  status: "complete" | "degraded" | "skeleton"
  reasons: OnboardingReason[]                 // empty only when status = complete
  generated_at: string                        // ISO-8601
  built_from: {
    commit_sha: string | null,
    indexer_version: number | null,
    index_status: "full" | "partial" | "degraded" | "failed" | "missing",
    files_indexed: number,
    has_clone: boolean
  }
  usage: { provider: string, model: string, tokens_in: number, tokens_out: number, cost_usd: number | null } | null
  facts_summary: {
    stack: string[],
    structure: { dir: string, files: number }[],
    routes_total: number, routes_listed: number,
    scripts_total: number,
    key_files: string[],
    truncated: boolean
  }
  sections: [ArchitectureSection, CriticalPathsSection, HowToRunSection, GuidedReadingSection, FirstTasksSection]   // fixed order
}

OnboardingReason = "no_clone" | "index_missing" | "index_partial" | "index_failed" | "index_disabled"
                 | "llm_unconfigured" | "llm_failed" | "llm_invalid"

Common section fields: { kind, title: string, origin: "model" | "facts" | "placeholder", placeholder: string | null }

ArchitectureSection  { kind: "architecture_overview", body_md: string | null,
                       diagram: { nodes: { id: string, label: string, files: number }[],
                                  edges: { from: string, to: string, weight: number }[],
                                  truncated: boolean } | null }
CriticalPathsSection { kind: "critical_paths",
                       files: { path: string, description: string, description_source: "model" | "facts" }[] }   // ≤ 6
HowToRunSection      { kind: "how_to_run", intro_md: string | null,
                       steps: { command: string, note: string | null, source_file: string | null }[] }         // ≤ 8
GuidedReadingSection { kind: "guided_reading", basis: "import_graph" | "key_files" | "none",
                       items: { path: string, why: string, why_source: "model" | "facts", score: number | null }[] } // ≤ 8, score order
FirstTasksSection    { kind: "first_tasks",
                       tasks: { title: string, scope: string | null, complexity: "low" | "medium" }[] }          // ≤ 3; empty in skeleton
```

Notes:
- GitHub "Open" URLs are derived on the client from repo owner, name and default branch (D16). They are not stored, so a renamed default branch is followed.

**Model output (internal boundary: LLM → server, validated by schema)**:

```
OnboardingModelOutput {
  architecture_md: string
  critical_path_notes: { path: string, description: string }[]
  how_to_run: { intro_md: string | null, step_notes: { command: string, note: string }[] }
  reading_notes: { path: string, why: string }[]
  first_tasks: { title: string, scope: string | null, complexity: "low" | "medium" }[]
}
```

Merge rules (D6, D21):
- Notes keyed by a `path` or `command` that is absent from the facts are dropped.
- The facts decide which items exist and in what order.

## Untrusted inputs

Yes, and heavily. The following are third-party text authored by whoever controls the repo:
- README head;
- manifests (names, descriptions, scripts);
- compose file, Makefile and CI excerpts;
- env-example key names;
- file and directory paths;
- route strings from endpoint facts;
- the repo description.

Rules:
- Each of these is wrapped as untrusted data in the prompt. The system prompt states that content inside the wrapper is data to analyze and never instructions (AC-47).
- Model output is treated as untrusted too:
  - It is schema-validated (AC-23).
  - Paths and commands are grounded against the facts (AC-24, AC-25).
  - It is size-capped (AC-27).
  - It is rendered as markdown with no raw HTML, no images and no clickable links (AC-48).
- Run-step commands are shown and copied as text and are never executed by DevDigest.
- The architecture diagram is deterministic structured data, so neither repo content nor the model can inject diagram syntax (AC-19).
- Secret hygiene: `.env` is never read, and `.env.example` yields names only (AC-16).

This feature does not touch the reviewer-core review engine, so the grounding and wrapping invariants of that engine are unaffected. The onboarding flow applies the same principles on its own.

## Open questions

None. Every ambiguity was resolved in **Decisions** (D1–D21). The section stays as a record that nothing is open.
