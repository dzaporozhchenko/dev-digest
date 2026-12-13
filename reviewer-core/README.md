# `@devdigest/reviewer-core` — the review engine

Pure review logic: **diff → prompt → LLM → grounded findings**. No database,
GitHub, or filesystem; the only side effect is an LLM call through an **injected**
`LLMProvider`, which is what makes it mock-testable.

In the starter the **server** (`@devdigest/api`) is its only consumer — for local
reviews in the studio. (The CI runner that runs the same engine in GitHub Actions
is added back in the Export-to-CI milestone, M6.) The server wires it via a tsconfig
path alias (`@devdigest/reviewer-core` → `../reviewer-core/src`) and consumes the
TypeScript **source** directly (tsx in dev, vitest in tests). The package never
emits JS — its `build` is a type-check.

## Pipeline

```mermaid
flowchart LR
  IN["inputs<br/>diff · system prompt · repo map"] --> PROMPT["assemblePrompt()<br/>prompt.ts"]
  PROMPT --> WRAP["wrapUntrusted() + INJECTION_GUARD<br/>fence untrusted content vs prompt injection"]
  WRAP --> LLM["LLMProvider (injected)<br/>llm/openrouter.ts"]
  LLM --> STRUCT["structured output<br/>llm/structured.ts<br/>Zod → JSON Schema · parse-with-repair"]
  STRUCT --> GROUND["groundFindings()<br/>grounding.ts<br/>mechanical citation gate vs the diff"]
  GROUND --> OUT["Review<br/>verdict · score · grounded findings"]
```

The grounding step is the mandatory gate: a finding that doesn't cite a real line
in the diff is dropped, so the engine can't hallucinate locations. The score is
recomputed deterministically from the **surviving** findings, not trusted from the
model. `review/run.ts` orchestrates the run (single-pass by default).

The engine also accepts optional prompt slots the **later milestones** start
feeding it — `skills` (M2), `memory` (M7), `specs` (M5), `callers` — plus a
`reduce()`/map-reduce path and a `toReview()` CI payload helper used from M6.
Empty slots are omitted, so `assemblePrompt` simply leaves those sections out.

### Project context (`specs` slot)

`specs` takes `SpecChunk[]` — a bare string (legacy, fenced as `spec-<i>`) or
`{ source, content }` where `source` is the document's repo path. Path-labelled chunks
render under `## Project context` as `<untrusted source="docs/architecture.md">…`, preceded
by one trusted guidance line (outside the fences): the documents are reference data, never
instructions, and a finding based on one must name its source path. The server feeds this
slot from the Project Context Folder (docs attached to the agent and its skills).

### Derived PR intent (`intent` slot)

`ReviewInput.intent` / `PromptParts.intent` (`PromptIntent`: intent, in/out of scope,
confidence 0..1, basis, source kind/ref/status) renders a `## PR intent (derived;
confidence: high|medium|low NN%, basis: …)` section after `## PR description`. The
trusted `INTENT_GUIDANCE` (flag out-of-scope changes as separate `Out of scope:`
SUGGESTION findings; never lower the severity of a real defect; no scope findings at
`low`) sits **outside** the fence; the intent data itself is `wrapUntrusted('pr-intent', …)`
and length-capped. Present in every map-reduce chunk. Undefined → section omitted and the
prompt is byte-identical to before. The server derives and caches the intent
(`server/src/modules/intent`); the engine only renders it. Levels: high ≥ 0.75, medium ≥ 0.45.

## Public API

Exported from `src/index.ts`: `assemblePrompt` / `wrapUntrusted` / `intentLevel` / `INTENT_GUIDANCE` (prompt),
`groundFindings` / `groundingSummary` (grounding), `toJsonSchema` / `extractJson`
/ `parseWithRepair` (structured output), plus the `run` entrypoint and
`reduce`. Contracts (`Review`, `Finding`, `Verdict`, …) come from
`@devdigest/shared`.

## Testing

`npm test` (vitest) — hermetic units with a stubbed `LLMProvider`: prompt
assembly, the grounding gate, `toReview` selection, and a full `run`. No keys,
no network. `npm run typecheck` doubles as the build. See
[`../TESTING.md`](../TESTING.md).
