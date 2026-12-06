/* Review findings rendered inside the diff (Smart Diff). The viewer is
   cross-route, so it never imports a route's FindingCard: the host supplies
   `renderFinding` and every label. */
import type { ReactNode } from "react";
import type { FindingRecord, Severity } from "@devdigest/shared";

/** Highest severity first. */
const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

/** What the viewer needs to mark lines and render findings. */
export interface DiffFindingsApi {
  /** Findings of the latest reviews (any file; the viewer filters by path). */
  findings: FindingRecord[];
  /** When false, the cards are hidden (stripe + severity label stay). */
  show: boolean;
  renderFinding: (f: FindingRecord) => ReactNode;
  labels: {
    severity: Record<Severity, string>;
    /** Tooltip / accessible name of the file-card dot. */
    fileDot: string;
    /** Title of the block for findings whose line is not in the patch. */
    unanchored: (count: number) => string;
  };
}

/** The most severe severity among `findings` (callers pass a non-empty list). */
export function topSeverity(findings: FindingRecord[]): Severity {
  let top: Severity = "SUGGESTION";
  for (const f of findings) if (SEVERITY_RANK[f.severity] < SEVERITY_RANK[top]) top = f.severity;
  return top;
}
