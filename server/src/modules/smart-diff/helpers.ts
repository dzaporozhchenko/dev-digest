/** Minimal shape of a review bundle (what `reviewRepo.reviewsForPull` returns). */
export interface ReviewBundle {
  review: { agentId: string | null; kind: string };
  findings: { file: string; startLine: number }[];
}

/**
 * Newest `kind:'review'` per agent. `bundles` must be newest-first (the order
 * `reviewsForPull` returns); the first one seen for an agent wins.
 */
export function latestReviewPerAgent<T extends ReviewBundle>(bundles: readonly T[]): T[] {
  const seen = new Set<string | null>();
  const out: T[] = [];
  for (const b of bundles) {
    if (b.review.kind !== 'review' || seen.has(b.review.agentId)) continue;
    seen.add(b.review.agentId);
    out.push(b);
  }
  return out;
}

/** Unique, ascending `start_line`s of the findings located in `path`. */
export function findingLinesFor(path: string, bundles: readonly ReviewBundle[]): number[] {
  const lines = new Set<number>();
  for (const b of bundles) {
    for (const f of b.findings) if (f.file === path) lines.add(f.startLine);
  }
  return [...lines].sort((a, b) => a - b);
}
