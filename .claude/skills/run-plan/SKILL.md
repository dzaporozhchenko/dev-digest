---
name: run-plan
description: Runs an already-approved DevDigest Implementation Plan (docs/plans/<…>.md, written by implementation-planner) end to end from the main session — dispatches implementer agents by the plan's Execution mode (multi-agent in phases of steps with disjoint files, or one single-agent pass), runs scripts/gates.sh once, builds the review bundle with scripts/review-diff.sh, gates with architecture-reviewer + plan-verifier in parallel (or plan-verifier in combined mode for small changes), then resolves their findings in a bounded fix loop. Starts FROM a plan — spec-creator and implementation-planner are run separately beforehand. Never commits, pushes or merges.
when_to_use: Triggers - "run the plan", "/run-plan", "execute the plan", "implement this plan", "implement docs/plans/<x>.md", "run-plan plan:<path>", "виконай план", "запусти план". Not for writing specs or plans, authoring tests (test-writer is not invoked), committing or pushing.
argument-hint: "plan:<path> [mode:multi|single] [max-fix:N] [notes…]"
---

# Run Plan — Implementation Plan executor

> **Take an approved Implementation Plan and drive it to reviewed code: implement by the plan's
> execution mode, gate with architecture-reviewer + plan-verifier, and resolve their findings in a
> bounded fix loop.**

You are the **orchestrator**, running in the main session. The spec (if any) and the plan already
exist and a human approved them (`spec-creator` and `implementation-planner` run separately — they
are **not** part of this skill). You do **not** implement or review yourself — you dispatch the
project agents (`.claude/agents/`) and keep only their short final reports in context. Spawn agents
with the `Agent` tool; run independent agents **concurrently** (several `Agent` calls in one message).

The project agents never spawn other agents — the whole chain is driven from here (see
`.claude/agents/README.md`, «Потік» and «Артефакти між агентами»). Agents exchange **paths**, not
retellings: pass the plan path, step IDs and the bundle path, never pasted plan text or diffs.

## Inputs (args)

| Token | Meaning | Default |
|-------|---------|---------|
| `plan:<path>` | Path to the approved Implementation Plan. **Required.** | — |
| free-text prose | Optional notes / constraints for this run (e.g. "skip phase 3 for now"). | — |
| `mode:multi` / `mode:single` | Override the plan's `Execution mode`. | read from the plan |
| `max-fix:<n>` | Cap on the fix loop (Step 4). | `3` |

If no `plan:` is given, ask for the plan path and stop — do not guess. State your interpretation of
the args in one line before starting.

## Guardrails (always)

- **Starts from a plan.** Never author a spec or a plan here. Plan missing, unreadable, without
  steps `S1..Sn`, or with `Status: чернетка` and no approval in the request → stop and ask.
- **No test-writer.** Coverage comes from the tests the plan's «План тестування» assigns to the
  implementer plus its self-verification. Test gaps the verifier finds are **reported** with a
  suggestion to run `test-writer` afterwards — not dispatched here.
- **No git mutations.** Never `git commit`, `push`, merge, `stash`, `reset`, or open a PR. The run
  ends at a review-clean working tree; committing is the user's call.
- **Bound the fix loop** to `max-fix` iterations; if findings remain, stop and report them.
- **Disjoint files for concurrent implementers.** Two steps run at the same time only if their
  `Файли` do not overlap — even when the plan says `Паралельно з`. Re-check; on overlap, serialise.
- **Keep context lean.** Hold the plan path and each agent's report — never paste an agent's
  transcript, the diff, or the bundle into your own reasoning or into another agent's prompt.

## Execution algorithm

### Step 0 — Read the plan

Read the plan file (not the `.notes.md`). From its header take `Spec:` and `Execution mode:`
(a `mode:` arg overrides it). For every step `S<N>` extract: `Файли`, `Скіли`, `Залежить від`,
`Паралельно з`, `Готово, коли`, `Перевірка кроку`. Build the dependency DAG from `Залежить від`
and group steps into **phases** (a phase = steps whose dependencies are all in earlier phases).
Print a one-line summary, e.g. `7 steps · multi-agent · phases [S1] → [S2‖S3‖S4] → [S5‖S6] → [S7] ·
fix loop max 3`.

### Step 1 — Implement

**single-agent:** spawn **one** `implementer` with: the plan path, `Execution mode: single-agent`,
and the run notes. It executes S1→Sn, runs the per-step checks and the final `scripts/gates.sh`
itself (see `.claude/agents/implementer.md`).

**multi-agent:** for each phase in order:
1. Spawn one `implementer` per step (or per small group of tightly related steps) in the phase,
   **concurrently, in one message**. Each prompt carries: the plan path; `Execution mode:
   multi-agent`; **its step IDs**; the `Файли` of the other steps running in this phase (so it stays
   in its lane); the instruction to run only its steps' `Перевірка кроку` and **not**
   `scripts/gates.sh`.
2. Wait for the whole phase. Collect the reports (`DONE | PARTIAL | BLOCKED`).
3. A `BLOCKED` or red step that later steps depend on → stop before the next phase; either dispatch
   a targeted retry (continue that same implementer — `SendMessage` with its id when available)
   or surface the question to the user. Never run a phase on top of a red dependency.
4. Next phase.

After the last phase run **`scripts/gates.sh`** yourself once (add `--no-it` if Docker is down).
A FAIL → hand the failing gate's log path to the implementer that owns the failing files (continue
it) and re-run `scripts/gates.sh` after its fix. This counts toward the fix loop's iterations.

### Step 2 — Build the review bundle

Run `scripts/review-diff.sh` (default base; add a pathspec only to drop unrelated files) and keep
the printed bundle path. Read only the bundle's «Stat» header to size the change.

### Step 3 — Review gate (read-only, fresh context)

Pick the topology by the rule in `.claude/agents/README.md`:

- **Small change** — ≤ 15 changed files **and** no new module, shared contract, migration or
  cross-package edge → spawn only **`plan-verifier`** with `mode: combined` (it also applies
  R1–R11).
- **Otherwise** — spawn **concurrently**:
  - **`architecture-reviewer`** with the bundle path + plan path → `APPROVE | CHANGES_REQUESTED`.
    For large boundary changes (new modules / package edges, > 40 files) pass `model: opus`.
  - **`plan-verifier`** with the plan path + bundle path → `PASS | FAIL | INCOMPLETE`. It reuses the
    cached gates via `scripts/gates.sh --check`.

Collect both verdicts.

### Step 4 — Fix loop (bounded)

Build the **fix backlog**:
- `architecture-reviewer` (or combined-mode «Архітектурні межі») findings with severity
  **blocker** or **major** (`minor` → report only).
- `plan-verifier` rows **Not met** or **Partially met** that are about code. Rows about missing
  tests → «Test gaps» in the report (no fix here). **Unverifiable** → report only.

Empty backlog → Step 5. Otherwise, for iteration `i = 1 … max-fix`:

1. **Group** findings by file into groups with disjoint files.
2. **Dispatch** the fixes — prefer **continuing the implementer that wrote those files**
   (`SendMessage`), otherwise a new `implementer` — concurrently where files are disjoint. Each gets:
   the plan path, the finding IDs with their text, `path:line` and the reviewer's fix direction, and
   *"Fix exactly these findings in these files, stay in scope, run the steps' checks."*
3. Run `scripts/gates.sh` once after the group finishes.
4. **Re-review only what changed:** `scripts/review-diff.sh <base> <touched paths…>`; re-run
   `architecture-reviewer` on that bundle; re-run `plan-verifier` only for the IDs that were
   Not met / Partially met.
5. Recompute the backlog:
   - empty → **break (gate passed)**;
   - same findings as last iteration (no progress) → break and flag as stuck;
   - otherwise → next iteration.

`max-fix` reached with a non-empty backlog → stop and list the remaining findings for a human.

### Step 5 — Final report

Output the report below. Do **not** commit or push. Offer next steps: INSIGHTS Phase B for the
candidates the agents proposed (`.claude/skills/engineering-insights/SKILL.md`), `test-writer` for
reported test gaps, `doc-writer` if the plan asks for docs, and `/workflow-retro` to review the run.

Route each test gap by **where the test must be written** before offering an agent:
`client/`, `server/`, `reviewer-core/` unit / it-tests → `test-writer`; e2e flows
(`e2e/specs/*.flow.json`) are outside test-writer's write scope (see
`.claude/agents/test-writer.md`) → `implementer`, and only if the flow needs no LLM call or
data mutation the e2e harness forbids — otherwise say so and leave it as a manual check.

## Output format (final report)

```
## Run Plan — <feature>

- **Plan:** `docs/plans/<…>.md` · spec: `<path or none>` · mode: multi-agent | single-agent
- **Implemented:** S1…Sn in <P> phases — <one line> · implementers: <N>
- **Gates:** `scripts/gates.sh` PASS | FAIL (<gate>) — hash <…>

### Review gate
- architecture-reviewer: APPROVE | CHANGES_REQUESTED — blocker <n> · major <n> · minor <n>  (or "skipped — small change, combined mode")
- plan-verifier (<standard|combined>): PASS | FAIL | INCOMPLETE — Met <n> · Partially <ids> · Not met <ids> · Unverifiable <ids>

### Fix loop
- iterations: <i> / <max-fix>
- resolved: <finding ids>
- **remaining (needs human):** <list, or "none">

### Test gaps (not fixed here)
- <id — what is missing> (or "none")  → suggest `test-writer` (unit / it) · `implementer` (e2e) · manual check

### Next step
Working tree is ready for review. Not committed — by design. Optional: INSIGHTS Phase B · `/workflow-retro`.
```

## When you cannot proceed

If `plan:` is missing or unreadable, or an implementer is blocked on something only a human can
decide — stop and say plainly what you need. A clear "blocked at S3, need X" is a valid result; a
half-run presented as complete is not.
