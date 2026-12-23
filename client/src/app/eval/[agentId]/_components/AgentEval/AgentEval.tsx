/* AgentEval — /eval/[agentId]: regression harness for one agent — latest metrics with
   deltas + sparklines, metric trend over runs, and the runs table with Compare. */
"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Icon, LineChart, MetricCard, SectionLabel, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { METRIC_COLORS } from "@/app/eval/_components/EvalDashboard/constants";
import { useAgent } from "@/lib/hooks/agents";
import { useEvalCases, useEvalRuns, useStartEvalRun } from "@/lib/hooks/eval";
import { delta, isActive, isScored } from "@/lib/eval-metrics";
import { notify } from "@/lib/toast";
import { RunsTable } from "./_components/RunsTable";
import { CompareRunsModal } from "./_components/CompareRunsModal";
import { biggestDrop } from "./helpers";
import { s } from "./styles";

const KEYS = ["recall", "precision", "citation"] as const;
const FIELD = { recall: "recall", precision: "precision", citation: "citation_rate" } as const;

export function AgentEval({ agentId }: { agentId: string }) {
  const t = useTranslations("evalAgent");
  const agent = useAgent(agentId);
  const cases = useEvalCases(agentId);
  const runs = useEvalRuns(agentId);
  const start = useStartEvalRun(agentId);
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  const runList = runs.data ?? [];
  const caseCount = (cases.data ?? []).length;
  // API returns newest first; charts and deltas want oldest → newest over final runs.
  const scored = runList.filter(isScored).reverse();
  const latest = scored[scored.length - 1];
  const prev = scored[scored.length - 2];
  const drop = latest && prev ? biggestDrop(prev, latest) : null;
  const charted = scored.filter((r) => KEYS.every((k) => r[FIELD[k]] != null));
  const series = (k: (typeof KEYS)[number]) => charted.map((r) => r[FIELD[k]] as number);
  const minV = Math.min(...KEYS.flatMap(series));
  const disabledReason = caseCount === 0 ? t("disabledNoCases") : runList.some(isActive) ? t("disabledActive") : undefined;

  // Set, don't flip: the vendored Checkbox (a <button> inside a <label>) can fire twice for one
  // click in Firefox/Safari when the check icon is hit, and two flips would cancel out.
  const select = (id: string, on: boolean) =>
    setSelected((cur) => (on ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter((x) => x !== id)));

  const crumb = [
    { label: t("page.crumbLab") },
    { label: t("page.crumbEval"), href: "/eval" },
    { label: agent.data?.name ?? "…" },
  ];

  if (agent.isError) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState fullScreen title={t("page.loadError")} onRetry={() => agent.refetch()} />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <Link href="/eval" style={s.back}>
          <Icon.ChevronLeft size={14} />
          {t("page.back")}
        </Link>
        {agent.isLoading || !agent.data ? (
          <Skeleton height={60} />
        ) : (
          <div style={s.titleRow}>
            <div>
              <div style={s.titleRow}>
                <h1 style={s.h1}>{agent.data.name}</h1>
                <Badge mono>{agent.data.model}</Badge>
              </div>
              <p style={s.subtitle}>{t("page.subtitle", { runs: runList.length, cases: caseCount })}</p>
            </div>
            <div style={s.actions}>
              <span title={disabledReason}>
                <Button
                  kind="primary"
                  icon="Play"
                  disabled={!!disabledReason}
                  loading={start.isPending}
                  onClick={() => start.mutate(undefined, { onError: () => notify.error(t("startFailed")) })}
                >
                  {t("page.runEval")}
                </Button>
              </span>
            </div>
          </div>
        )}

        {drop && latest && prev && (
          <div role="alert" style={s.alert}>
            <Icon.AlertTriangle size={16} style={{ color: "var(--warn)" }} />
            <span>
              {t("alert", {
                metric: t(`metrics.${drop.metric}`),
                pts: drop.pts,
                version: latest.agent_version,
                prev: prev.agent_version,
              })}
            </span>
          </div>
        )}

        <div style={s.metrics}>
          {KEYS.map((k) => (
            <MetricCard
              key={k}
              label={t(`metrics.${k}`).toUpperCase()}
              value={latest?.[FIELD[k]] == null ? "—" : Math.round(latest[FIELD[k]]! * 100)}
              suffix={latest?.[FIELD[k]] == null ? undefined : "%"}
              delta={latest && prev ? (delta(prev[FIELD[k]], latest[FIELD[k]]) ?? undefined) : undefined}
              color={METRIC_COLORS[k]}
              trend={charted.length > 1 ? series(k) : undefined}
            />
          ))}
        </div>

        <div style={s.panel}>
          <SectionLabel
            icon="TrendingUp"
            right={
              <div style={s.trendLegend}>
                {KEYS.map((k) => (
                  <span key={k} style={s.legendItem}>
                    <span style={{ ...s.swatch, background: METRIC_COLORS[k] }} />
                    {t(`trend.${k}`)}
                  </span>
                ))}
              </div>
            }
          >
            {t("trend.title")}
          </SectionLabel>
          {charted.length > 1 ? (
            <LineChart
              w={1200}
              h={240}
              yMin={Math.min(0.6, Math.floor(minV * 10) / 10)}
              series={KEYS.map((k) => ({ name: t(`trend.${k}`), color: METRIC_COLORS[k], data: series(k) }))}
            />
          ) : (
            <div style={s.muted}>{t("trend.empty")}</div>
          )}
        </div>

        <RunsTable runs={runList} selected={selected} onSelect={select} onCompare={() => setComparing(true)} />
        {comparing && selected.length === 2 && (
          <CompareRunsModal runIds={[selected[0]!, selected[1]!]} onClose={() => setComparing(false)} />
        )}
      </div>
    </AppShell>
  );
}
