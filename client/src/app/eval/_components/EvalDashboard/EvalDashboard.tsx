/* EvalDashboard — /eval: per-agent latest-metric cards (→ agent editor Evals tab)
   and the 20 most recent eval runs across all agents with status badges. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { Badge, EmptyState, ErrorState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { useEvalOverview } from "../../../../lib/hooks/eval";
import { MiniBar } from "./_components/MiniBar";
import { METRIC_COLORS, RUNS_GRID_COLS, STATUS_COLORS } from "./constants";
import { fmtDate, toPct } from "./helpers";
import { s } from "./styles";

export function EvalDashboard() {
  const t = useTranslations("evalDashboard");
  const router = useRouter();
  const { data, isLoading, isError, refetch } = useEvalOverview();
  const agents = data?.agents ?? [];
  const runs = data?.recent_runs ?? [];

  const metric = (label: string, value: number | null, color: string) => {
    const pct = toPct(value);
    return (
      <div style={s.metric}>
        <div style={s.metricLabel}>{label}</div>
        <div className="tnum" style={s.metricValue(color)}>
          {pct == null ? "—" : `${pct}%`}
        </div>
      </div>
    );
  };

  const statusBadge = (r: EvalRunSummary) => (
    <Badge color={STATUS_COLORS[r.status].color} bg={STATUS_COLORS[r.status].bg}>
      {t(`status.${r.status}`)}
    </Badge>
  );

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbEval") }]}>
      <div style={s.page}>
        <h1 style={s.h1}>{t("page.heading")}</h1>
        <p style={s.subtitle}>{t("page.subtitle")}</p>

        {isLoading && <Skeleton height={80} />}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {data && agents.length === 0 && (
          <EmptyState
            icon="Gauge"
            title={t("empty.title")}
            body={t("empty.body")}
            cta={t("empty.cta")}
            onCta={() => router.push("/agents")}
          />
        )}
        {data && agents.length > 0 && (
          <>
            <SectionLabel icon="Cpu">{t("page.agents")}</SectionLabel>
            <div style={s.cards}>
              {agents.map((a) => {
                const r = a.latest_run;
                return (
                  <Link key={a.agent_id} href={`/agents/${a.agent_id}?tab=evals`} style={s.card}>
                    <span style={s.cardIcon}>
                      <Icon.Cpu size={20} />
                    </span>
                    <div style={s.cardMain}>
                      <div style={s.cardTitle}>
                        {a.name}
                        <Badge mono>{a.model}</Badge>
                      </div>
                      <div style={s.cardSub}>
                        {r
                          ? t("card.lastRun", {
                              version: r.agent_version,
                              date: fmtDate(r.started_at),
                              passed: r.passed,
                              total: r.cases_total,
                            })
                          : t("card.noRun", { count: a.case_count })}
                      </div>
                    </div>
                    {metric(t("card.recall"), r?.recall ?? null, METRIC_COLORS.recall)}
                    {metric(t("card.precision"), r?.precision ?? null, METRIC_COLORS.precision)}
                    {metric(t("card.citation"), r?.citation_rate ?? null, METRIC_COLORS.citation)}
                    <Icon.ChevronRight size={16} style={s.chevron} />
                  </Link>
                );
              })}
            </div>

            <SectionLabel icon="History">{t("page.recentRuns")}</SectionLabel>
            <div style={s.tableWrap}>
              <div style={s.headRow(RUNS_GRID_COLS)}>
                {(["agent", "startedAt", "version", "recall", "precision", "citation", "pass", "status"] as const).map(
                  (c) => (
                    <div key={c}>{t(`table.${c}`)}</div>
                  ),
                )}
              </div>
              {runs.length === 0 ? (
                <div style={s.emptyRuns}>{t("noRuns")}</div>
              ) : (
                runs.map((r, i) => (
                  <div key={r.id} style={s.row(RUNS_GRID_COLS, i === runs.length - 1)}>
                    <span style={s.agentName}>{r.agent_name}</span>
                    <span className="mono" style={s.muted}>
                      {fmtDate(r.started_at)}
                    </span>
                    <span className="mono" style={s.version}>
                      v{r.agent_version}
                    </span>
                    <MiniBar value={r.recall} color={METRIC_COLORS.recall} />
                    <MiniBar value={r.precision} color={METRIC_COLORS.precision} />
                    <MiniBar value={r.citation_rate} color={METRIC_COLORS.citation} />
                    <span className="tnum" style={s.pass}>
                      {r.passed}/{r.cases_total}
                    </span>
                    {statusBadge(r)}
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
