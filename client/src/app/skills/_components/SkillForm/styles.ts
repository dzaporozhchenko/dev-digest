import type { CSSProperties } from "react";

export const s = {
  error: { color: "var(--crit)" } satisfies CSSProperties,
  preview: {
    minHeight: 200,
    maxHeight: 420,
    overflow: "auto",
    padding: "10px 14px",
    borderRadius: 7,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    fontSize: 14,
    lineHeight: 1.55,
  } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
} as const;
