import type { IconName } from "@devdigest/ui";

export type BlastView = "tree" | "graph";
export const VIEWS: readonly BlastView[] = ["tree", "graph"];

/** Tree indentation per depth level (px) — mirrors the design prototype (blast.jsx). */
export const TREE_INDENT = 18;

/** Symbol kinds rendered with a trailing "()" (calls), matching the prototype. */
export const CALLABLE_KINDS: ReadonlySet<string> = new Set(["function", "method", "arrow_function"]);

export const STAT_ICONS: Record<"symbols" | "callers" | "endpoints" | "crons", IconName> = {
  symbols: "Code",
  callers: "CornerDownRight",
  endpoints: "Globe",
  crons: "Clock",
};
