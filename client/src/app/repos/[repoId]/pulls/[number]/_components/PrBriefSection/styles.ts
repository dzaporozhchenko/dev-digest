import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  summary: { margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "var(--text-secondary)" } satisfies CSSProperties,
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "stretch" } satisfies CSSProperties,
  // One-cell grid: the card inside stretches to the row height, so both columns match.
  col: { display: "grid", minWidth: 0 } satisfies CSSProperties,
  card: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  divider: { height: 1, background: "var(--border)" } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-secondary)", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  warn: { fontSize: 13, color: "var(--text-secondary)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 12px", background: "var(--bg-elevated)" } satisfies CSSProperties,
} as const;
