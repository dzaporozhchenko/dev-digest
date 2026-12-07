/* BlastRadiusCard — "Blast radius" section of the PR Overview: stats, tree/graph of
   changed symbols → callers → endpoints/crons, degraded badge + Resync, Prior PRs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Card, Icon, MonoLink, SectionLabel } from "@devdigest/ui";
import type { BlastRadiusResponse, DownstreamImpact } from "@devdigest/shared";
import { useBlastRadius, useResyncRepoIntel } from "@/lib/hooks";
import { githubBlobUrl } from "@/lib/github-urls";
import { BlastGraph } from "../BlastGraph";
import { PriorPrsAccordion } from "../PriorPrsAccordion";
import { CALLABLE_KINDS, STAT_ICONS, VIEWS, type BlastView } from "./constants";
import { s } from "./styles";

function Stats({ stats }: { stats: BlastRadiusResponse["stats"] }) {
  const t = useTranslations("blast");
  return (
    <div style={s.stats}>
      {(["symbols", "callers", "endpoints", "crons"] as const).map((k) => {
        const I = Icon[STAT_ICONS[k]];
        return (
          <span key={k} style={s.stat}>
            <I size={13} style={s.statIcon} />
            <b className="tnum" style={s.statNum}>
              {stats[k]}
            </b>
            {t(`stat.${k}`)}
          </span>
        );
      })}
    </div>
  );
}

function SymbolNode({
  item,
  kind,
  open,
  onToggle,
  data,
}: {
  item: DownstreamImpact;
  kind: string | undefined;
  open: boolean;
  onToggle: () => void;
  data: BlastRadiusResponse;
}) {
  const t = useTranslations("blast");
  const label = kind && CALLABLE_KINDS.has(kind) ? `${item.symbol}()` : item.symbol;
  const lastCaller = item.callers.length - 1;
  const hasChips = item.endpoints_affected.length > 0;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-label={t(open ? "collapse" : "expand", { symbol: item.symbol })}
        onClick={onToggle}
        style={s.symbolRow(open)}
      >
        <Icon.ChevronRight size={13} style={s.chevron(open)} />
        <Icon.Code size={13} style={{ color: "var(--accent)", flexShrink: 0 }} />
        <span className="mono" style={s.symbolName}>
          {label}
        </span>
        <span style={s.callerCount}>{t("callerCount", { count: item.callers.length })}</span>
      </button>
      {open && (
        <div style={s.children}>
          {item.callers.map((c, i) => (
            <div key={`${c.file}:${c.line}:${c.name}`} style={s.callerRow}>
              <span style={s.connectorV(i === lastCaller && !hasChips)} />
              <span style={s.connectorH} />
              <Icon.CornerDownRight size={13} style={s.callerIcon} />
              <MonoLink href={githubBlobUrl(data.repo_full_name, data.link_sha, c.file, c.line)}>
                {`${c.file}:${c.line}`}
              </MonoLink>
              <span className="mono" style={s.callerName}>
                {c.name}
              </span>
            </div>
          ))}
          {item.endpoints_affected.length > 0 && (
            <div style={s.chips(8)}>
              {item.endpoints_affected.map((e) => (
                <Badge key={e} mono icon="Globe" color="var(--accent-text)" bg="var(--accent-bg)">
                  {e}
                </Badge>
              ))}
            </div>
          )}
          {item.crons_affected.length > 0 && (
            <div style={s.chips(6)}>
              {item.crons_affected.map((e) => (
                <Badge key={e} mono icon="Clock" color="var(--warn)" bg="var(--warn-bg)">
                  {e}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BlastTree({ data }: { data: BlastRadiusResponse }) {
  const t = useTranslations("blast");
  const [open, setOpen] = React.useState<Record<string, boolean>>(() => {
    const first = data.downstream[0]?.symbol;
    return first ? { [first]: true } : {};
  });
  const kinds = React.useMemo(
    () => new Map(data.changed_symbols.map((c) => [c.name, c.kind])),
    [data.changed_symbols],
  );

  if (data.downstream.every((d) => d.callers.length === 0)) {
    return <div style={s.muted}>{t("noDownstream", { count: data.downstream.length })}</div>;
  }
  return (
    <div style={s.tree}>
      {data.downstream.map((d) => (
        <SymbolNode
          key={d.symbol}
          item={d}
          kind={kinds.get(d.symbol)}
          open={!!open[d.symbol]}
          onToggle={() => setOpen((o) => ({ ...o, [d.symbol]: !o[d.symbol] }))}
          data={data}
        />
      ))}
    </div>
  );
}

function DegradedRow({ data, prId }: { data: BlastRadiusResponse; prId: string }) {
  const t = useTranslations("blast");
  const qc = useQueryClient();
  const resync = useResyncRepoIntel(data.repo_id);
  const [started, setStarted] = React.useState(false);
  return (
    <div style={s.degradedRow}>
      <span title={data.reason ? t(`reason.${data.reason}`) : undefined}>
        <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
          {t("degraded.badge")}
          {data.reason ? ` · ${t(`reason.${data.reason}`)}` : ""}
        </Badge>
      </span>
      <Button
        kind="ghost"
        size="sm"
        icon="RefreshCw"
        loading={resync.isPending}
        onClick={() =>
          resync.mutate(undefined, {
            onSuccess: () => {
              setStarted(true);
              qc.invalidateQueries({ queryKey: ["blast", prId] });
            },
          })
        }
      >
        {t("resync")}
      </Button>
      {started && <span style={s.hint}>{t("resyncStarted")}</span>}
      {resync.isError && (
        <span role="alert" style={s.error}>
          {t("resyncFailed")}
        </span>
      )}
    </div>
  );
}

export function BlastRadiusCard({ prId, headSha }: { prId: string | null; headSha?: string | null }) {
  const t = useTranslations("blast");
  const { data, isLoading, isError } = useBlastRadius(prId, headSha);
  const [view, setView] = React.useState<BlastView>("tree");

  if (!prId || isLoading) return null;
  if (isError || !data) {
    return (
      <section>
        <SectionLabel icon="Workflow">{t("title")}</SectionLabel>
        <div role="alert" style={s.error}>
          {t("loadError")}
        </div>
      </section>
    );
  }

  return (
    <Card>
      <SectionLabel icon="Workflow">{t("title")}</SectionLabel>
      <div style={s.header}>
        <Stats stats={data.stats} />
        <div style={s.segmented} role="group" aria-label={t("toggleLabel")}>
          {VIEWS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={view === k}
              onClick={() => setView(k)}
              style={s.segment(view === k)}
            >
              {t(`view.${k}`)}
            </button>
          ))}
        </div>
      </div>
      {data.degraded && <DegradedRow data={data} prId={prId} />}
      {data.downstream.length === 0 ? (
        <div style={s.muted}>{t("empty")}</div>
      ) : view === "tree" ? (
        <BlastTree data={data} />
      ) : (
        <BlastGraph downstream={data.downstream} callerFacts={data.caller_facts} />
      )}
      {data.downstream.length > 0 && (
        <div style={s.limits}>{t("limits", { max: data.limits.max_callers_per_symbol })}</div>
      )}
      <div style={s.divider} />
      <PriorPrsAccordion prId={prId} headSha={headSha} repoFullName={data.repo_full_name} />
    </Card>
  );
}
