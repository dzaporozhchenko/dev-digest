export type ConfidenceLevel = "high" | "medium" | "low";

/** Mirrors reviewer-core's `intentLevel` (client can't import runtime values from shared). */
export function confidenceLevel(confidence: number): ConfidenceLevel {
  if (confidence >= 0.75) return "high";
  if (confidence >= 0.45) return "medium";
  return "low";
}

export function formatCost(costUsd: number | null): string | null {
  if (costUsd == null) return null;
  return costUsd < 0.01 ? `$${costUsd.toFixed(4)}` : `$${costUsd.toFixed(2)}`;
}
