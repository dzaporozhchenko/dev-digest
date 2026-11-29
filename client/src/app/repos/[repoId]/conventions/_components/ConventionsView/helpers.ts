import type { Convention, ConventionList, ConventionStatus } from "@devdigest/shared";

export type Groups = Record<ConventionStatus, Convention[]>;

/** Split candidates by review state, keeping the server's order (confidence desc). */
export function groupByStatus(candidates: Convention[]): Groups {
  const g: Groups = { pending: [], accepted: [], rejected: [] };
  for (const c of candidates) g[c.status].push(c);
  return g;
}

/** Which body the page shows below the header. */
export type ViewState = "never-run" | "scanning" | "none-found" | "list";

export function viewState(list: ConventionList, extracting: boolean): ViewState {
  if (list.candidates.length > 0) return "list";
  const s = list.last_run?.status;
  if (extracting || s === "queued" || s === "running") return "scanning";
  if (!list.last_run) return "never-run";
  // A failed first run shows the error banner above the empty state.
  return s === "failed" ? "never-run" : "none-found";
}
