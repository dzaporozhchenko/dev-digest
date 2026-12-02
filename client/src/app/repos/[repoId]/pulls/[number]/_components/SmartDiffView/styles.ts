import type { CSSProperties } from "react";

/** Co-located styles for SmartDiffView. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  toolbar: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" } satisfies CSSProperties,
  hint: { fontSize: 12.5, color: "var(--text-muted)", marginLeft: 8 } satisfies CSSProperties,
  group: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  groupHeader: (empty: boolean): CSSProperties => ({
    position: "sticky",
    top: 0,
    zIndex: 1,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 4px",
    background: "var(--bg-primary)",
    cursor: empty ? "default" : "pointer",
    opacity: empty ? 0.5 : 1,
    fontSize: 13,
  }),
  marker: (color: string): CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: 2,
    background: color,
    flexShrink: 0,
  }),
  label: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  findingsCount: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    color: "var(--crit)",
    fontWeight: 600,
  } satisfies CSSProperties,
  findingsDot: { width: 6, height: 6, borderRadius: "50%", background: "var(--crit)" } satisfies CSSProperties,
  filesCount: { color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
