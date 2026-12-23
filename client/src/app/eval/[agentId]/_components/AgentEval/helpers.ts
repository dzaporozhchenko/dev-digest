import type { EvalConfigSnapshot, EvalRunSummary } from "@devdigest/shared";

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

export const canCompare = (selected: EvalRunSummary[]) =>
  selected.length === 2 && selected.every((r) => r.status === "done" || r.status === "partial");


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

/** Largest recall/precision regression from `prev` to `latest`, in whole points; null if neither dropped. */
export function biggestDrop(
  prev: EvalRunSummary,
  latest: EvalRunSummary,
): { metric: "recall" | "precision"; pts: number } | null {
  let best: { metric: "recall" | "precision"; pts: number } | null = null;
  for (const metric of ["recall", "precision"] as const) {
    const a = prev[metric];
    const b = latest[metric];
    if (a == null || b == null) continue;
    const pts = Math.round((a - b) * 100);
    if (pts > 0 && (!best || pts > best.pts)) best = { metric, pts };
  }
  return best;
}
