/* BlastGraph — hierarchical node-link SVG: changed symbol → callers → endpoints.
   Pure SVG (no graph library); layout lives in helpers.ts. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Chip } from "@devdigest/ui";
import type { BlastCallerFacts, DownstreamImpact } from "@devdigest/shared";
import { NODE_H } from "./constants";
import { edgePath, layoutGraph, truncateLabel, type GraphNodeKind } from "./helpers";

const NODE_STROKE: Record<GraphNodeKind, string> = {
  symbol: "var(--accent)",
  caller: "var(--border-strong)",
  endpoint: "var(--accent)",
  more: "var(--border)",
};

export function BlastGraph({
  downstream,
  callerFacts,
}: {
  downstream: DownstreamImpact[];
  callerFacts: Record<string, BlastCallerFacts>;
}) {
  const t = useTranslations("blast");
  const [selected, setSelected] = React.useState(0);
  const active = downstream[selected] ?? downstream[0];
  const layout = React.useMemo(
    () => (active ? layoutGraph(active, callerFacts) : null),
    [active, callerFacts],
  );

  if (!active || !layout || downstream.every((d) => d.callers.length === 0)) {
    return <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{t("graph.empty")}</div>;
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {downstream.map((d, i) => (
          <span key={d.symbol}>
            <Chip active={i === selected} onClick={() => setSelected(i)}>
              <span className="mono">{d.symbol}</span>
            </Chip>
          </span>
        ))}
      </div>
      <div style={{ overflowX: "auto" }}>
        <svg
          width={layout.width}
          height={layout.height}
          role="img"
          aria-label={t("graph.ariaLabel")}
          style={{ display: "block" }}
        >
          {layout.edges.map((e) => (
            <path
              key={e.id}
              d={edgePath(e.from, e.to)}
              fill="none"
              stroke={e.secondary ? "var(--border)" : "var(--border-strong)"}
              strokeWidth={1.5}
            />
          ))}
          {layout.nodes.map((n) => (
            <g key={n.id} transform={`translate(${n.x - n.w / 2},${n.y - NODE_H / 2})`}>
              <title>{n.kind === "more" ? t("graph.more", { count: n.count ?? 0 }) : n.label}</title>
              <rect
                width={n.w}
                height={NODE_H}
                rx={6}
                fill="var(--bg-elevated)"
                stroke={NODE_STROKE[n.kind]}
                strokeWidth={1.25}
              />
              <text
                x={n.w / 2}
                y={17}
                textAnchor="middle"
                fontSize={11}
                fontFamily="JetBrains Mono, monospace"
                fill={n.kind === "more" ? "var(--text-muted)" : "var(--text-primary)"}
              >
                {n.kind === "more" ? t("graph.more", { count: n.count ?? 0 }) : truncateLabel(n.label)}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div style={{ display: "flex", gap: 14, fontSize: 11, color: "var(--text-muted)", marginTop: 8, paddingLeft: 4 }}>
        <span>● {t("legend.symbol")}</span>
        <span>● {t("legend.callers")}</span>
        <span>● {t("legend.endpoints")}</span>
      </div>
    </div>
  );
}
