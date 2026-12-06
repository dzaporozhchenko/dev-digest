import type { FindingRecord, PrFile, ReviewRecord, SmartDiff, SmartDiffRole } from "@devdigest/shared";

export interface FileGroup {
  role: SmartDiffRole;
  files: PrFile[];
}

/**
 * Findings of the latest review of each agent. `reviews` is newest-first (the order
 * `GET /pulls/:id/reviews` returns), so the first `kind:'review'` seen per agent wins.
 * Mirrors the server's `latestReviewPerAgent`.
 */
export function latestFindings(reviews: readonly ReviewRecord[] | undefined): FindingRecord[] {
  const seen = new Set<string | null>();
  const out: FindingRecord[] = [];
  for (const r of reviews ?? []) {
    if (r.kind !== "review" || seen.has(r.agent_id)) continue;
    seen.add(r.agent_id);
    out.push(...r.findings);
  }
  return out;
}

/**
 * Group `files` by the roles in `smartDiff`: group order from the response, files in
 * the given (GitHub) order. A path the response does not know falls back to `core`.
 */
export function groupFiles(files: readonly PrFile[], smartDiff: SmartDiff): FileGroup[] {
  const roleOf = new Map<string, SmartDiffRole>();
  const groups = new Map<SmartDiffRole, PrFile[]>();
  for (const g of smartDiff.groups) {
    groups.set(g.role, []);
    for (const f of g.files) roleOf.set(f.path, g.role);
  }
  for (const f of files) {
    const role = roleOf.get(f.path) ?? "core";
    const list = groups.get(role) ?? [];
    list.push(f);
    groups.set(role, list);
  }
  return [...groups].map(([role, list]) => ({ role, files: list }));
}

/** How many files of the group have at least one finding (2 files / 5 findings → 2). */
export function filesWithFindings(group: FileGroup, findings: readonly FindingRecord[]): number {
  const paths = new Set(findings.map((f) => f.file));
  return group.files.filter((f) => paths.has(f.path)).length;
}
