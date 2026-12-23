"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { MetricCard } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { delta, isScored, usd } from "@/lib/eval-metrics";
import { METRIC_COLORS } from "@/app/eval/_components/EvalDashboard/constants";
import { s } from "../../styles";

const KEYS = [
  ["recall", "recall"],
  ["precision", "precision"],
  ["citation", "citation_rate"],
] as const;

/** Compact dashboard: latest done/partial run vs the one before it. `runs` is newest first. */
export function EvalMetrics({ agentId, runs }: { agentId: string; runs: EvalRunSummary[] }) {
  const t = useTranslations("evalsTab.metrics");
  const [latest, prev] = runs.filter(isScored);
  return (
    <section style={s.metricsBox}>
      <div style={s.metricsHead}>
        <div>
          <h3 style={s.metricsTitle}>{t("title")}</h3>
          <div style={s.metricsSub}>{t("subtitle")}</div>
        </div>
        <Link href={`/eval/${agentId}`} style={s.metricsLink}>
          {t("viewRuns")}
        </Link>
      </div>
      {latest ? (
        <>
          <div style={s.metricsGrid}>
            {KEYS.map(([label, field]) => (
              <MetricCard
                key={label}
                label={t(label).toUpperCase()}
                value={latest[field] == null ? "—" : Math.round(latest[field]! * 100)}
                suffix={latest[field] == null ? undefined : "%"}
                delta={prev ? (delta(prev[field], latest[field]) ?? undefined) : undefined}
                color={METRIC_COLORS[label]}
              />
            ))}
          </div>
          <div style={s.metricsSub}>
            {t("passed", { passed: latest.passed, total: latest.cases_total })} · {t("cost", { cost: usd(latest.cost_usd) })}
          </div>
        </>
      ) : (
        <div style={s.metricsSub}>{t("empty")}</div>
      )}
    </section>
  );
}
