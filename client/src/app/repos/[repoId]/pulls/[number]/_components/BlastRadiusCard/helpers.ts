import type { DownstreamImpact } from "@devdigest/shared";

export interface SplitDownstream {
  withCallers: DownstreamImpact[];
  noCallers: DownstreamImpact[];
}

/** Splits changed symbols into those with callers (tree/graph) and those without
 *  (one collapsed row). Keeps the server's rank order inside each half. */
export function splitDownstream(downstream: DownstreamImpact[]): SplitDownstream {
  const withCallers: DownstreamImpact[] = [];
  const noCallers: DownstreamImpact[] = [];
  for (const d of downstream) (d.callers.length > 0 ? withCallers : noCallers).push(d);
  return { withCallers, noCallers };
}
