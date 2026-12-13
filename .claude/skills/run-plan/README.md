# Run Plan skill

Implementation Plan executor for DevDigest. One command takes an **already-approved** plan
(`docs/plans/<…>.md`, written by `implementation-planner`) and drives it to reviewed code. It
dispatches the project agents, keeps only their short reports in its own context, and resolves
review findings in a bounded fix loop.

Spec authoring (`spec-creator`) and planning (`implementation-planner`) run **separately**
beforehand. This command starts from the plan.

## What it does

It runs in the main session as the **orchestrator**. It never implements or reviews itself: it
spawns the agents, runs independent ones concurrently, and never commits, pushes or merges.

```
args: plan:<path>  [mode:multi|single]  [max-fix:N]
  └─ read plan (steps S1..Sn · Файли · Залежить від · Execution mode) → phases
       └─ implementer ×N        (multi-agent: per phase, disjoint files · single-agent: one pass)
            └─ scripts/gates.sh  (once, cached by code hash)
                 └─ scripts/review-diff.sh → bundle
                      └─ architecture-reviewer ‖ plan-verifier   (small change: plan-verifier combined)
                           └─ fix loop ×≤max-fix  (blocker/major + Not met/Partially met → re-review touched files)
                                └─ final report (+ test gaps, INSIGHTS candidates, /workflow-retro)
```

## When to invoke

- `/run-plan plan:docs/plans/<branch>.md` (optionally `mode:single`, `max-fix:2`, free-text notes)
- Phrases: "run the plan", "execute the plan", "implement docs/plans/<x>.md", "виконай план".

## Inputs

| Token | Meaning | Default |
|-------|---------|---------|
| `plan:<path>` | Approved Implementation Plan. **Required.** | — |
| free-text prose | Notes and constraints for this run | — |
| `mode:multi` / `mode:single` | Override the plan's `Execution mode` | read from plan |
| `max-fix:<n>` | Cap on the fix loop | `3` |

## Agents orchestrated

| Stage | Agent | Model | Role |
|-------|-------|-------|------|
| Build | `implementer` ×N | sonnet | Assigned steps (multi-agent) or the whole plan (single-agent); step checks |
| Gate | `scripts/gates.sh` | — | Typecheck + tests once per code state; cached for plan-verifier |
| Review | `architecture-reviewer` | sonnet (opus for large boundary changes) | R1–R11 boundary checklist on the bundle |
| Review | `plan-verifier` | sonnet | Requirement traceability (`AC`/`S`/`T`/`X`, spec `AC-N`); `combined` adds R1–R11 |
| Fix | `implementer` (continued) | sonnet | Resolve blocker/major + Not met/Partially met |

**Not invoked here:** `spec-creator` and `implementation-planner` (run beforehand), and `test-writer`.
Test gaps are reported, and you can run `test-writer` afterwards.

## Guardrails

- Starts from an approved plan and never authors a spec or a plan.
- No git mutations: the run ends at a review-clean working tree.
- The fix loop is bounded by `max-fix`. Remaining findings go to a human; the loop never runs
  forever.
- Concurrent implementers own disjoint files. The orchestrator re-checks this, not only the plan's
  `Паралельно з`.
- Agents receive paths (plan, step IDs, bundle), not pasted text.

## File structure

```
run-plan/
├── SKILL.md     ← orchestrator: phased execution + review gate + bounded fix loop
└── README.md    ← this file
```

Ported from the upstream course repo (`lesson-5-lab/sdd-finish`) and adapted to this fork's
agents, plan format (`S1..Sn`, `Файли`, `Паралельно з`), `scripts/gates.sh` and
`scripts/review-diff.sh`. Upstream's `pr-self-review` hand-off was dropped.
