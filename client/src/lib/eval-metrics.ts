/* Shared eval-metric formatting/delta helpers (agent Evals tab + /eval/[agentId]). */
import type { EvalRunSummary } from "@devdigest/shared";

/** new − old; null when either side is unavailable (no delta shown). */
export function delta(oldV: number | null, newV: number | null): number | null {
  return oldV == null || newV == null ? null : newV - oldV;
}

/** Ratio metric → percent string, `—` when unavailable. */
export const pct = (v: number | null): string => (v == null ? "—" : `${Math.round(v * 100)}%`);
// Eval runs on cheap models cost fractions of a cent — keep 4 decimals below $0.01 so they don't read as $0.00.
export const usd = (v: number | null): string =>
  v == null ? "—" : `$${v.toFixed(Math.abs(v) > 0 && Math.abs(v) < 0.01 ? 4 : 2)}`;

export type Tone = "good" | "bad" | "flat";
/** `higherIsBetter` is false for cost. */
export function tone(d: number | null, higherIsBetter: boolean): Tone {
  if (d == null || Math.abs(d) < 1e-9) return "flat";
  return d > 0 === higherIsBetter ? "good" : "bad";
}

export const isActive = (r: EvalRunSummary) => r.status === "queued" || r.status === "running";
/** Runs whose metrics are final: done/partial. */
export const isScored = (r: EvalRunSummary) => r.status === "done" || r.status === "partial";
