import React from "react";
import { toPct } from "../../helpers";
import { s } from "./styles";

/** Inline percentage bar for the recent-runs table; null renders an empty bar and "—". */
export function MiniBar({ value, color }: { value: number | null; color: string }) {
  const pct = toPct(value);
  return (
    <div style={s.wrap}>
      <div style={s.track}>
        <div style={s.fill(pct ?? 0, color)} />
      </div>
      <span className="mono tnum" style={s.value}>
        {pct == null ? "—" : `${pct}%`}
      </span>
    </div>
  );
}
