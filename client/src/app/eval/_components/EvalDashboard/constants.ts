import type { EvalRunStatus } from "@devdigest/shared";

/** Recent-runs table column template. */
export const RUNS_GRID_COLS = "1.3fr 150px 50px 1fr 1fr 1fr 70px 90px";

/** Metric → token colour used on cards and mini-bars. */
export const METRIC_COLORS = {
  recall: "var(--accent)",
  precision: "var(--ok)",
  citation: "var(--warn)",
} as const;

export const STATUS_COLORS: Record<EvalRunStatus, { color: string; bg: string }> = {
  queued: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
  running: { color: "var(--accent)", bg: "var(--bg-hover)" },
  done: { color: "var(--ok)", bg: "var(--ok-bg)" },
  partial: { color: "var(--warn)", bg: "var(--warn-bg)" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)" },
};
