import type { ConfidenceLevel } from "./helpers";

/** Badge colours per confidence level — CSS variables only. */
export const LEVEL_STYLE: Record<ConfidenceLevel, { color: string; bg: string }> = {
  high: { color: "var(--ok)", bg: "var(--ok-bg)" },
  medium: { color: "var(--warn)", bg: "var(--warn-bg)" },
  low: { color: "var(--text-muted)", bg: "var(--bg-hover)" },
};
