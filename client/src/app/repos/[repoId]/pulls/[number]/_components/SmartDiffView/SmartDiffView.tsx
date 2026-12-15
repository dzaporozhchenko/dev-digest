/* SmartDiffView — Files changed grouped by role (core → tests → wiring → docs →
   boilerplate) with per-group finding counts, or the plain GitHub order.
   Layout follows the design prototype (diff.jsx "Reviewer-Ordered Diff"):
   "N files · +A −D" summary with a Smart/Original segmented switch on the right,
   accordion group headers (chevron, marker, label, description, ● N, count).
   docs and boilerplate groups start collapsed; inside them only file cards with
   findings start open.
   Presentational: the data (smart-diff roles, findings) comes from DiffTab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile, SmartDiff, SmartDiffRole } from "@devdigest/shared";
import { DiffViewer, type DiffCommentApi, type DiffFindingsApi, type DiffTarget } from "@/components/diff-viewer";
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
  target,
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
  /** Deep-link target: its group is expanded once per target. */
  target?: DiffTarget | null;
}) {
  const t = useTranslations("prReview");
  const [order, setOrder] = React.useState<Order>("smart");
  // Accordion state: roles whose group is collapsed. docs/boilerplate start collapsed.
  const [closed, setClosed] = React.useState<ReadonlySet<SmartDiffRole>>(() => new Set(COLLAPSED_ROLES));

  const groups = React.useMemo(() => (smartDiff ? groupFiles(files, smartDiff) : []), [files, smartDiff]);

  // Deps [target, groups]: smartDiff may arrive after the target. Once per file|line, so the
  // user can collapse the group again.
  const applied = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!target) return;
    const key = `${target.file}|${target.line}`;
    const role = groups.find((g) => g.files.some((f) => f.path === target.file))?.role;
    if (!role || applied.current === key) return;
    applied.current = key;
    setClosed((prev) => {
      if (!prev.has(role)) return prev;
      const next = new Set(prev);
      next.delete(role);
      return next;
    });
  }, [target, groups]);

  if (!smartDiff) {
    return <DiffViewer files={files} commenting={commenting} findings={findings} target={target} />;
  }

  const toggle = (role: SmartDiffRole) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(role)) next.delete(role);
      else next.add(role);
      return next;
    });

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
        <DiffViewer files={files} commenting={commenting} findings={findings} target={target} />
      ) : (
        groups.map((g) => {
          const empty = g.files.length === 0;
          const isOpen = !empty && !closed.has(g.role);
          const withFindings = reviewCount > 0 ? filesWithFindings(g, findings.findings) : 0;
          return (
            <section key={g.role} style={s.group} data-role={g.role}>
              <div
                role="button"
                tabIndex={empty ? -1 : 0}
                aria-expanded={isOpen}
                aria-disabled={empty || undefined}
                data-testid={`group-header-${g.role}`}
                style={s.groupHeader(empty)}
                onClick={() => !empty && toggle(g.role)}
                onKeyDown={(e) => {
                  if (!empty && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    toggle(g.role);
                  }
                }}
              >
                <Icon.ChevronRight size={13} style={s.chevron(isOpen)} />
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
              {isOpen && (
                <DiffViewer
                  files={g.files}
                  commenting={commenting}
                  findings={findings}
                  collapsed={COLLAPSED_ROLES.includes(g.role)}
                  target={target}
                />
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
