/* IntentCard — "Intent" section of the PR Overview: the derived goal, in/out of
   scope, how sure we are, what it was derived from, and Re-derive. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Chip, ConfidenceNum, EmptyState, Icon, SectionLabel } from "@devdigest/ui";
import type { IntentSource, PrIntentDetail } from "@devdigest/shared";
import { useDeriveIntent, useIntent } from "@/lib/hooks";
import { LEVEL_STYLE } from "./constants";
import { confidenceLevel, formatCost } from "./helpers";
import { s } from "./styles";

function ScopeColumn({
  title,
  items,
  icon,
  color,
  none,
}: {
  title: string;
  items: string[];
  icon: "Check" | "X";
  color: string;
  none: string;
}) {
  const I = Icon[icon];
  return (
    <div>
      <div style={s.colTitle}>{title}</div>
      {items.length === 0 ? (
        <div style={s.none}>{none}</div>
      ) : (
        <ul style={s.list}>
          {items.map((text, i) => (
            <li key={i} style={s.item("var(--text-secondary)")}>
              <I size={14} style={{ color, marginTop: 3, flexShrink: 0 }} />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SourceBadge({ source }: { source: IntentSource }) {
  const t = useTranslations("intent");
  const muted = source.status === "skipped" || source.status === "unresolved";
  const label = `${t(`sourceKind.${source.kind}`)}${source.ref ? ` · ${source.ref}` : ""}`;
  const title = `${t(`sourceStatus.${source.status}`)}${source.reason ? ` — ${source.reason}` : ""}`;
  return (
    <span title={title}>
      <Badge
        mono
        color={muted ? "var(--text-muted)" : "var(--text-secondary)"}
        style={muted ? { opacity: 0.7 } : undefined}
      >
        {label}
      </Badge>
    </span>
  );
}

function IntentBody({ intent, onRederive, rederiving, failed }: {
  intent: PrIntentDetail;
  onRederive: () => void;
  rederiving: boolean;
  failed: boolean;
}) {
  const t = useTranslations("intent");
  const [showSources, setShowSources] = React.useState(false);
  const level = confidenceLevel(intent.confidence);
  const cost = formatCost(intent.cost_usd);
  const meta = [intent.model, cost].filter(Boolean).join(" · ");

  return (
    <section>
      <SectionLabel
        icon="Target"
        right={
          <Button kind="ghost" size="sm" icon="RefreshCw" onClick={onRederive} loading={rederiving}>
            {t("rederive")}
          </Button>
        }
      >
        {t("title")}
      </SectionLabel>
      <div style={s.box}>
        <p style={s.quote}>{intent.intent}</p>

        <div style={s.badges}>
          <Badge color={LEVEL_STYLE[level].color} bg={LEVEL_STYLE[level].bg} dot>
            {t(`level.${level}`)}
          </Badge>
          <ConfidenceNum value={intent.confidence} />
          {intent.basis === "inferred" && (
            <span title={t("inferredHint")}>
              <Badge>{t("inferred")}</Badge>
            </span>
          )}
          {intent.derivation === "heuristic" && (
            <span title={t("heuristicHint")}>
              <Badge color="var(--warn)" bg="var(--warn-bg)">
                {t("heuristic")}
              </Badge>
            </span>
          )}
          {intent.stale && (
            <span title={t("staleHint")}>
              <Badge color="var(--warn)" bg="var(--warn-bg)" icon="Clock">
                {t("stale")}
              </Badge>
            </span>
          )}
        </div>

        <div style={s.columns}>
          <ScopeColumn
            title={t("inScope")}
            items={intent.in_scope}
            icon="Check"
            color="var(--ok)"
            none={t("none")}
          />
          <ScopeColumn
            title={t("outOfScope")}
            items={intent.out_of_scope}
            icon="X"
            color="var(--text-muted)"
            none={t("none")}
          />
        </div>

        <div>
          <div style={s.footer}>
            <Chip active={showSources} onClick={() => setShowSources((v) => !v)}>
              {t("sources", { count: intent.sources.length })}
            </Chip>
            {meta && <span style={s.meta}>{meta}</span>}
          </div>
          {showSources && (
            <div style={s.sourceRow}>
              {intent.sources.map((src, i) => (
                <SourceBadge key={`${src.kind}-${src.ref}-${i}`} source={src} />
              ))}
            </div>
          )}
        </div>
        {failed && <div role="alert" style={s.error}>{t("deriveError")}</div>}
      </div>
    </section>
  );
}

export function IntentCard({ prId }: { prId: string | null }) {
  const t = useTranslations("intent");
  const { data, isLoading, isError } = useIntent(prId);
  const derive = useDeriveIntent(prId);

  if (!prId || isLoading) return null;
  if (isError) return <div role="alert" style={s.error}>{t("loadError")}</div>;

  if (!data) {
    return (
      <section>
        <SectionLabel icon="Target">{t("title")}</SectionLabel>
        <div style={s.box}>
          <EmptyState
            icon="Target"
            title={t("empty.title")}
            body={t("empty.body")}
            cta={t("empty.cta")}
            onCta={() => derive.mutate()}
            ctaLoading={derive.isPending}
          />
          {derive.isError && <div role="alert" style={s.error}>{t("deriveError")}</div>}
        </div>
      </section>
    );
  }

  return (
    <IntentBody
      intent={data}
      onRederive={() => derive.mutate()}
      rederiving={derive.isPending}
      failed={derive.isError}
    />
  );
}
