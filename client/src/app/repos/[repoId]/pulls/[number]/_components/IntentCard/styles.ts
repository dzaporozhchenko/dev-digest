import type { CSSProperties } from "react";

export const s = {
  box: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } satisfies CSSProperties,
  quote: {
    margin: 0,
    fontSize: 15,
    fontStyle: "italic",
    lineHeight: 1.55,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  badges: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } satisfies CSSProperties,
  columns: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: 18,
  } satisfies CSSProperties,
  colTitle: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    marginBottom: 8,
  } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  item: (color: string): CSSProperties => ({
    display: "flex",
    gap: 8,
    alignItems: "flex-start",
    fontSize: 14,
    lineHeight: 1.45,
    color,
  }),
  none: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  sourceRow: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
