import type { CSSProperties } from "react";
import { PR_HEADER_HEIGHT_VAR } from "../PrDetailHeader";

/** Co-located styles for SmartDiffView — sizes mirror the design prototype (diff.jsx). */
export const s = {
  toolbar: { display: "flex", alignItems: "center", gap: 12, marginBottom: 14 } satisfies CSSProperties,
  summary: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  add: { color: "var(--code-add-text)" } satisfies CSSProperties,
  del: { color: "var(--code-del-text)" } satisfies CSSProperties,
  /** Smart / Original order segmented switch. */
  segmented: {
    marginLeft: "auto",
    display: "flex",
    gap: 2,
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 7,
    padding: 2,
  } satisfies CSSProperties,
  segment: (active: boolean): CSSProperties => ({
    padding: "3px 11px",
    fontSize: 11.5,
    fontWeight: 600,
    borderRadius: 5,
    border: "none",
    cursor: "pointer",
    fontFamily: "inherit",
    background: active ? "var(--bg-elevated)" : "transparent",
    color: active ? "var(--text-primary)" : "var(--text-muted)",
  }),
  hint: { fontSize: 12.5, color: "var(--text-muted)", margin: "-6px 0 14px" } satisfies CSSProperties,
  group: { marginBottom: 18 } satisfies CSSProperties,
  groupHeader: (empty: boolean): CSSProperties => ({
    position: "sticky",
    // stick right under the (also sticky) PR header, which publishes its height
    top: `var(${PR_HEADER_HEIGHT_VAR}, 0px)`,
    zIndex: 1,
    display: "flex",
    alignItems: "center",
    gap: 9,
    padding: "6px 0",
    marginBottom: 8,
    background: "var(--bg-primary)",
    cursor: empty ? "default" : "pointer",
    userSelect: "none",
    opacity: empty ? 0.5 : 1,
  }),
  chevron: (open: boolean): CSSProperties => ({
    flexShrink: 0,
    color: "var(--text-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .12s",
  }),
  marker: (color: string): CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: 2,
    background: color,
    flexShrink: 0,
  }),
  label: { fontSize: 12.5, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  desc: { fontSize: 11.5, color: "var(--text-muted)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  findingsCount: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    fontSize: 11,
    color: "var(--crit)",
    fontWeight: 600,
  } satisfies CSSProperties,
  findingsDot: { width: 6, height: 6, borderRadius: "50%", background: "var(--crit)" } satisfies CSSProperties,
  filesCount: { fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
