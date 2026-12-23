import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  track: { flex: 1, height: 6, borderRadius: 3, background: "var(--bg-hover)", overflow: "hidden" } satisfies CSSProperties,
  fill: (pct: number, color: string): CSSProperties => ({ width: `${pct}%`, height: "100%", background: color }),
  value: { width: 34, textAlign: "right", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
};
