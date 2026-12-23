import type { AgentEvalCase, EvalConfigSnapshot, EvalRunSummary } from "@devdigest/shared";

export type DiffLine = { type: "same" | "add" | "del"; text: string };

/** Line diff via LCS table: O(n·m) — fine for prompt-sized inputs (hundreds of lines). */
export function lineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) out.push({ type: "del", text: a[i++]! });
    else out.push({ type: "add", text: b[j++]! });
  }
  while (i < a.length) out.push({ type: "del", text: a[i++]! });
  while (j < b.length) out.push({ type: "add", text: b[j++]! });
  return out;
}

/** new − old; null when either side is unavailable (no delta shown). */
export function delta(oldV: number | null, newV: number | null): number | null {
  return oldV == null || newV == null ? null : newV - oldV;
}

/** Ratio metric → percent string, `—` when unavailable. */
export const pct = (v: number | null): string => (v == null ? "—" : `${Math.round(v * 100)}%`);
export const usd = (v: number | null): string => (v == null ? "—" : `$${v.toFixed(2)}`);

export type Tone = "good" | "bad" | "flat";
/** `higherIsBetter` is false for cost. */
export function tone(d: number | null, higherIsBetter: boolean): Tone {
  if (d == null || Math.abs(d) < 1e-9) return "flat";
  return d > 0 === higherIsBetter ? "good" : "bad";
}

export const isActive = (r: EvalRunSummary) => r.status === "queued" || r.status === "running";
export const canCompare = (selected: EvalRunSummary[]) =>
  selected.length === 2 && selected.every((r) => r.status === "done" || r.status === "partial");

export const countKinds = (c: AgentEvalCase) => ({
  mustFind: c.expectations.filter((e) => e.kind === "must_find").length,
  mustNot: c.expectations.filter((e) => e.kind === "must_not_flag").length,
});

export interface ConfigChange {
  field: string;
  from: string;
  to: string;
}
const skillsKey = (c: EvalConfigSnapshot) =>
  c.skills
    .map((s) => `${s.id}@v${s.version}`)
    .sort()
    .join(", ") || "—";

/** provider / model / strategy / skills (id or version) differences; empty when identical. */
export function configChanges(a: EvalConfigSnapshot, b: EvalConfigSnapshot): ConfigChange[] {
  const pairs: [string, string, string][] = [
    ["provider", a.provider, b.provider],
    ["model", a.model, b.model],
    ["strategy", String(a.strategy), String(b.strategy)],
    ["skills", skillsKey(a), skillsKey(b)],
  ];
  return pairs.filter(([, x, y]) => x !== y).map(([field, from, to]) => ({ field, from, to }));
}
