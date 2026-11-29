import type { Convention } from "@devdigest/shared";
import { githubBlobUrl } from "../../../../../../lib/github-urls";
import { CONFIDENT_THRESHOLD } from "./constants";

/** Deep link to the evidence file (pinned to the default branch) at its line range. */
export function evidenceUrl(repoFullName: string, branch: string, c: Convention): string {
  return githubBlobUrl(
    repoFullName,
    branch,
    c.evidence_path,
    c.evidence_line_start ?? undefined,
    c.evidence_line_end ?? undefined,
  );
}

/** Green when the model is confident, amber otherwise (same split as the design). */
export function confidenceColor(confidence: number): string {
  return confidence >= CONFIDENT_THRESHOLD ? "var(--ok)" : "var(--warn)";
}

export function confidencePct(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}
