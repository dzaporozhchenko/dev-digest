import type { CSSProperties } from "react";

export const s = {
  // The Modal pads only its header/footer; the body pads itself to line up with them.
  stack: { display: "flex", flexDirection: "column", gap: 12, padding: "18px 24px 22px" } satisfies CSSProperties,
  pickTitle: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45 } satisfies CSSProperties,
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    maxHeight: 320,
    overflowY: "auto",
  } satisfies CSSProperties,
  path: { fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } satisfies CSSProperties,
  count: { fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  error: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    padding: "8px 10px",
    borderRadius: 8,
    background: "var(--crit-bg)",
    color: "var(--crit)",
    fontSize: 12.5,
  } satisfies CSSProperties,
};
