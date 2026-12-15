import type { CSSProperties } from "react";

export const SEV_COLOR = { high: "var(--crit)", medium: "var(--warn)", low: "var(--info)" } as const;

export const s = {
  row: { display: "flex", flexWrap: "wrap", gap: 8 } satisfies CSSProperties,
  pill: (color: string, open: boolean): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "5px 10px",
    borderRadius: 6,
    fontSize: 12.5,
    cursor: "pointer",
    color: "var(--text-primary)",
    border: `1px solid ${open ? color : "var(--border)"}`,
    background: open ? "var(--bg-hover)" : "transparent",
  }),
  icon: (color: string): CSSProperties => ({ color }),
  detail: { marginTop: 10, fontSize: 12.5, lineHeight: 1.55, color: "var(--text-secondary)" } satisfies CSSProperties,
  refs: { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 } satisfies CSSProperties,
  ref: {
    fontFamily: "var(--font-mono)",
    fontSize: 12,
    background: "none",
    border: "none",
    padding: 0,
    cursor: "pointer",
    color: "var(--accent)",
  } satisfies CSSProperties,
  muted: { fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
};
