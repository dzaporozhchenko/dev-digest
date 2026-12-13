import type { CSSProperties } from "react";

/** Shared styles for the tour section cards — mirror the design prototype (screen_tour.jsx). */
export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    marginBottom: 14,
    overflow: "hidden",
    scrollMarginTop: 16,
  } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "13px 16px",
    width: "100%",
    background: "transparent",
    border: "none",
    cursor: "pointer",
    textAlign: "left",
    color: "inherit",
  } satisfies CSSProperties,
  iconBox: {
    width: 28,
    height: 28,
    borderRadius: 7,
    background: "var(--accent-bg)",
    color: "var(--accent)",
    display: "grid",
    placeItems: "center",
  } satisfies CSSProperties,
  title: { fontSize: 14.5, fontWeight: 600, flex: 1, margin: 0 } satisfies CSSProperties,
  chevron: (open: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    transform: open ? "rotate(180deg)" : "none",
    transition: "transform .15s",
  }),
  body: { padding: "0 16px 16px" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 8, marginTop: 4 } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-muted)", margin: "4px 0 0" } satisfies CSSProperties,
  mono: { fontSize: 12, color: "var(--accent-text)" } satisfies CSSProperties,
  openLink: {
    fontSize: 12.5,
    fontWeight: 500,
    color: "var(--text-secondary)",
    padding: "5px 9px",
    borderRadius: 6,
    textDecoration: "none",
  } satisfies CSSProperties,
};
