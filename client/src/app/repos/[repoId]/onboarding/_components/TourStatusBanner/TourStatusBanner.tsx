"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { OnboardingReason, OnboardingTour, OnboardingTourState } from "@devdigest/shared";

const INDEX_REASONS: readonly OnboardingReason[] = [
  "no_clone",
  "index_missing",
  "index_partial",
  "index_failed",
  "index_disabled",
];

const box = (tone: "warn" | "error" | "info"): React.CSSProperties => ({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 10,
  padding: "10px 12px",
  borderRadius: 8,
  marginBottom: 12,
  fontSize: 13,
  lineHeight: 1.45,
  border: `1px solid ${tone === "error" ? "var(--crit)" : "var(--border)"}`,
  background: tone === "error" ? "var(--crit-bg)" : "var(--bg-surface)",
  color: tone === "error" ? "var(--crit)" : "var(--text-secondary)",
});

/** Honest status above the tour: index reasons + Resync, stale hint, last attempt, first-attempt failure. */
export function TourStatusBanner({
  tour,
  stale,
  lastAttempt,
  generating,
  resyncing,
  onRegenerate,
  onResync,
}: {
  tour: OnboardingTour | null;
  stale: boolean;
  lastAttempt: OnboardingTourState["last_attempt"];
  generating: boolean;
  resyncing: boolean;
  onRegenerate: () => void;
  onResync: () => void;
}) {
  const t = useTranslations("onboarding");
  const format = useFormatter();
  const date = tour ? format.dateTime(new Date(tour.generated_at), { dateStyle: "medium" }) : "";
  const indexReasons = tour ? tour.reasons.filter((r) => INDEX_REASONS.includes(r)) : [];

  if (!tour) {
    if (lastAttempt?.outcome !== "failed" || generating) return null;
    return (
      <div role="alert" style={box("error")}>
        <Icon.AlertOctagon size={15} />
        <span style={{ flex: 1 }}>
          <strong>{t("lastAttempt.failedNoTour")}</strong>
          {lastAttempt.message ? ` — ${lastAttempt.message}` : ""}
        </span>
        <Button kind="secondary" size="sm" icon="RefreshCw" onClick={onRegenerate}>
          {t("lastAttempt.retry")}
        </Button>
      </div>
    );
  }

  return (
    <>
      {indexReasons.length > 0 && (
        <div style={box("warn")}>
          {indexReasons.map((r) => (
            <Badge key={r} icon="AlertTriangle" color="var(--warn)" bg="var(--warn-bg)">
              {t(`reason.${r}`)}
            </Badge>
          ))}
          <Button kind="secondary" size="sm" icon="RefreshCw" loading={resyncing} disabled={resyncing} onClick={onResync}>
            {t("resync.button")}
          </Button>
        </div>
      )}
      {stale && (
        <div style={box("info")}>
          <Icon.Clock size={15} />
          <span style={{ flex: 1 }}>{t("stale.body")}</span>
          <Button kind="secondary" size="sm" icon="RefreshCw" disabled={generating} onClick={onRegenerate}>
            {t("stale.action")}
          </Button>
        </div>
      )}
      {lastAttempt && (
        <div role="status" style={box(lastAttempt.outcome === "failed" ? "error" : "info")}>
          <Icon.AlertOctagon size={15} />
          <span>
            {lastAttempt.outcome === "failed"
              ? t("lastAttempt.failed", { date })
              : t("lastAttempt.keptPrevious", { date })}
          </span>
        </div>
      )}
    </>
  );
}
