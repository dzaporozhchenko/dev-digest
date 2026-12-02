/* SmartDiffView — Files changed grouped by role (core → tests → wiring → docs →
   boilerplate) with per-group finding counts, or the plain GitHub order.
   Layout follows the design prototype (diff.jsx "Reviewer-Ordered Diff"):
   "N files · +A −D" summary with a Smart/Original segmented switch on the right,
   always-visible group headers (marker, label, description, count). docs and
   boilerplate start with their file cards collapsed.
   Presentational: the data (smart-diff roles, findings) comes from DiffTab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrFile, SmartDiff } from "@devdigest/shared";
import { DiffViewer, type DiffCommentApi, type DiffFindingsApi } from "@/components/diff-viewer";
import { COLLAPSED_ROLES, ROLE_COLOR, ROLE_DESC_KEY, ROLE_LABEL_KEY } from "./constants";
import { filesWithFindings, groupFiles } from "./helpers";
import { s } from "./styles";

type Order = "smart" | "original";

export interface DiffTotals {
  files: number;
  additions: number;
  deletions: number;
}

export function SmartDiffView({
  files,
  smartDiff,
  findings,
  commenting,
  reviewCount,
  totals,
}: {
  /** PR files in GitHub order. */
  files: PrFile[];
  /** Absent while loading / on error → plain GitHub order, no toolbar. */
  smartDiff?: SmartDiff;
  findings: DiffFindingsApi;
  commenting?: DiffCommentApi;
  /** Number of `kind:'review'` reviews run so far (0 → "no review yet" hint). */
  reviewCount: number;
  /** PR-level totals for the "N files · +A −D" summary. */
  totals: DiffTotals;
}) {
  const t = useTranslations("prReview");
  const [order, setOrder] = React.useState<Order>("smart");

  const groups = React.useMemo(() => (smartDiff ? groupFiles(files, smartDiff) : []), [files, smartDiff]);

  if (!smartDiff) {
    return <DiffViewer files={files} commenting={commenting} findings={findings} />;
  }

  const orders: [Order, string][] = [
    ["smart", t("smartDiff.smartOrder")],
    ["original", t("smartDiff.originalOrder")],
  ];

  return (
    <div>
      <div style={s.toolbar}>
        <div style={s.summary}>
          {t("smartDiff.filesCount", { count: totals.files })} ·{" "}
          <span className="mono" style={s.add}>
            +{totals.additions}
          </span>{" "}
          <span className="mono" style={s.del}>
            −{totals.deletions}
          </span>
        </div>
        <div role="group" aria-label={t("smartDiff.orderLabel")} style={s.segmented}>
          {orders.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={order === key}
              onClick={() => setOrder(key)}
              style={s.segment(order === key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {reviewCount === 0 && <div style={s.hint}>{t("smartDiff.noReviewYet")}</div>}

      {order === "original" ? (
        <DiffViewer files={files} commenting={commenting} findings={findings} />
      ) : (
        groups.map((g) => {
          const empty = g.files.length === 0;
          const withFindings = reviewCount > 0 ? filesWithFindings(g, findings.findings) : 0;
          return (
            <section key={g.role} style={s.group} data-role={g.role}>
              <div data-testid={`group-header-${g.role}`} style={s.groupHeader(empty)}>
                <span style={s.marker(ROLE_COLOR[g.role])} />
                <span style={s.label}>{t(ROLE_LABEL_KEY[g.role])}</span>
                <span style={s.desc}>{t(ROLE_DESC_KEY[g.role])}</span>
                <span style={s.spacer} />
                {withFindings > 0 && (
                  <span style={s.findingsCount} title={t("smartDiff.filesWithFindings", { count: withFindings })}>
                    <span style={s.findingsDot} />
                    {withFindings}
                  </span>
                )}
                <span className="tnum" style={s.filesCount}>
                  {t("smartDiff.filesCount", { count: g.files.length })}
                </span>
              </div>
              {!empty && (
                <DiffViewer
                  files={g.files}
                  commenting={commenting}
                  findings={findings}
                  collapsed={COLLAPSED_ROLES.includes(g.role)}
                />
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
