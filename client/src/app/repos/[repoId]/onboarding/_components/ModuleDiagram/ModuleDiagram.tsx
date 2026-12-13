"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import type { TourArchitectureSection } from "@devdigest/shared";
import { layoutDiagram } from "./helpers";

export function ModuleDiagram({ diagram }: { diagram: TourArchitectureSection["diagram"] }) {
  const t = useTranslations("onboarding");
  const markerId = useId();
  if (!diagram || diagram.nodes.length === 0) {
    return <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: 0 }}>{t("placeholder.noGraph")}</p>;
  }
  const L = layoutDiagram(diagram.nodes, diagram.edges);
  return (
    <div>
      <svg
        role="img"
        aria-label={t("diagram.label")}
        width="100%"
        height={L.height}
        viewBox={`0 0 ${L.width} ${L.height}`}
        style={{ background: "var(--bg-primary)", borderRadius: 8, border: "1px solid var(--border)" }}
      >
        <defs>
          <marker id={markerId} markerWidth={8} markerHeight={8} refX={6} refY={3} orient="auto">
            <path d="M0,0 L6,3 L0,6" fill="none" stroke="var(--text-muted)" strokeWidth={1.25} />
          </marker>
        </defs>
        {L.edges.map((e) => (
          <line
            key={`${e.from}->${e.to}`}
            x1={e.x1}
            y1={e.y1}
            x2={e.x2}
            y2={e.y2}
            stroke="var(--text-muted)"
            strokeWidth={1.25}
            markerEnd={`url(#${markerId})`}
          />
        ))}
        {L.nodes.map((n) => (
          <g key={n.id} transform={`translate(${n.x},${n.y})`}>
            <rect width={n.w} height={n.h} rx={7} fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth={1.25} />
            <text x={n.w / 2} y={21} textAnchor="middle" fontSize={12} fontFamily="JetBrains Mono, monospace" fill="var(--text-primary)">
              {n.label.length > 16 ? `${n.label.slice(0, 15)}…` : n.label}
            </text>
          </g>
        ))}
      </svg>
      {diagram.truncated && (
        <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "6px 0 0" }}>{t("diagram.truncated")}</p>
      )}
    </div>
  );
}
