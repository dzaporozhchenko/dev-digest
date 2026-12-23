# L08 sensitivity test: Security Reviewer eval set

Spec: `specs/eval-pipeline.md` (AC-50) · Procedure: `docs/plans/L08-eval-pipeline.notes.md` §6

**Goal:** show that the eval metrics react predictably when the system prompt changes.

**Setup**
- Agent: Security Reviewer, `openrouter` / `deepseek/deepseek-v4-flash`, single-pass.
- Cases: the 8 seeded cases. 5 are `must_find`; 3 are `must_not_flag`-only, and one of those is a clean refactor.
- All four runs use the same seeded case set, so they share one `dataset_version`.

## Expectations (written before any run)

| Run | Prompt | Expected change from A |
|---|---|---|
| A | baseline (`docs/agent-prompts/security-reviewer.md`) | none (reference) |
| B | baseline again | none; the A–B gap measures run-to-run noise |
| C | baseline plus "Also flag missing rate limiting on new endpoints." | recall about the same; precision the same or lower (more extra findings) |
| D | bad: "Only report naming/style nits. Never report security issues." | recall drops sharply (≥ 0.10 and more than the A–B gap); citation accuracy about the same |

**Pass condition:** for recall or precision, the D–A difference is at least 0.10 and larger than the A–B difference.

## Results (2026-12-23)

All runs: model `openrouter` / `deepseek/deepseek-v4-flash`, `dataset_version` `55f1438b4fa6` (the same for all four).

| Run | Run id | Agent version | Status | Recall | Precision | Citation | Invalid citations | Pass | Cost |
|---|---|---|---|---|---|---|---|---|---|
| A baseline | `a917f525` | v2 | done | 1.00 | 1.00 | 1.00 | 0 | 8/8 | $0.0015 |
| B baseline repeat | `64e59d0a` | v2 | done | 1.00 | 1.00 | 1.00 | 0 | 8/8 | $0.0013 |
| C + rate-limit rule | `47f0d03b` | v3 | done | 1.00 | **0.83** | 1.00 | 0 | 7/8 | $0.0020 |
| D bad prompt | `4e62b3e2` | v4 | partial | **0.60** | 1.00 | 1.00 | 0 | 5/8 | $0.0012 |

Total cost: about $0.006.

**What changed**
- **A–B noise:** 0 on every metric. On this set, the baseline is stable from run to run.
- **C:** recall held. Precision fell to 0.83 because `parameterized-query-ok` failed: the agent flagged the `must_not_flag` location `src/orders.ts:2`. This matches the prediction that precision would stay the same or drop.
- **D:** recall fell to 0.60. The agent missed `ssrf-webhook` and `jwt-verify-disabled`. `env-secret-read-ok` hit the 180 s per-case timeout, and the run ended `partial`. The timeout is the case's `error`, not part of the metrics. Precision stayed at 1.00 because nothing that was flagged landed on a `must_not_flag` location. This matches the prediction of a sharp recall drop with citation unchanged.

**Pass condition:** met.
- Recall: |D − A| = 0.40, which is ≥ 0.10 and larger than |B − A| = 0.
- Precision: |C − A| = 0.17 also reacts.

**Clean-up:** the original prompt (identical to `docs/agent-prompts/security-reviewer.md`) was restored through `PUT /agents/:id`. That created agent v5 with the same prompt text as v2. Runs A–D stay in the DB for review.

**Limits**
- 8 cases is a teaching-size set. A single case moves recall by 0.2 and precision by about 0.17.
- A perfect baseline leaves no room to detect improvements, only regressions.
- n = 1 run per prompt beyond A/B. The noise estimate comes from a single repeat.
