/* SmartDiffView — Files changed grouped by role (core → tests → wiring → docs →
   boilerplate) with per-group finding counts, or the plain GitHub order.
   Presentational: the data (smart-diff roles, findings) comes from DiffTab. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { PrFile, SmartDiff } from "@devdigest/shared";
import { DiffViewer, type DiffCommentApi, type DiffFindingsApi } from "@/components/diff-viewer";
import { COLLAPSED_ROLES, ROLE_COLOR, ROLE_LABEL_KEY } from "./constants";
import { filesWithFindings, groupFiles } from "./helpers";
import { s } from "./styles";

type Order = "smart" | "original";

export function SmartDiffView({
  files,
  smartDiff,
  findings,
  commenting,
  reviewCount,
}: {
  /** PR files in GitHub order. */
  files: PrFile[];
  /** Absent while loading / on error → plain GitHub order, no toolbar. */
  smartDiff?: SmartDiff;
  findings: DiffFindingsApi;
  commenting?: DiffCommentApi;
  /** Number of `kind:'review'` reviews run so far (0 → "no review yet" hint). */
  reviewCount: number;
}) {
  const t = useTranslations("prReview");
  const [order, setOrder] = React.useState<Order>("smart");
  // Roles whose group body is open; docs/boilerplate start closed.
  const [closed, setClosed] = React.useState<Set<string>>(() => new Set(COLLAPSED_ROLES));

  const groups = React.useMemo(() => (smartDiff ? groupFiles(files, smartDiff) : []), [files, smartDiff]);

  if (!smartDiff) {
    return <DiffViewer files={files} commenting={commenting} findings={findings} />;
  }

  const toggle = (role: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(role)) next.delete(role);
      else next.add(role);
      return next;
    });

  return (
    <div style={s.wrap}>
      <div style={s.toolbar}>
        <Button kind="ghost" size="sm" active={order === "smart"} onClick={() => setOrder("smart")}>
          {t("smartDiff.smartOrder")}
        </Button>
        <Button kind="ghost" size="sm" active={order === "original"} onClick={() => setOrder("original")}>
          {t("smartDiff.originalOrder")}
        </Button>
        {reviewCount === 0 && <span style={s.hint}>{t("smartDiff.noReviewYet")}</span>}
      </div>

      {order === "original" ? (
        <DiffViewer files={files} commenting={commenting} findings={findings} />
      ) : (
        groups.map((g) => {
          const empty = g.files.length === 0;
          const isOpen = !empty && !closed.has(g.role);
          const withFindings = reviewCount > 0 ? filesWithFindings(g, findings.findings) : 0;
          return (
            <section key={g.role} style={s.group} data-role={g.role}>
              <div
                role="button"
                aria-expanded={isOpen}
                data-testid={`group-header-${g.role}`}
                style={s.groupHeader(empty)}
                onClick={() => !empty && toggle(g.role)}
              >
                <Icon.ChevronRight
                  size={13}
                  style={{ transform: isOpen ? "rotate(90deg)" : "none", color: "var(--text-muted)" }}
                />
                <span style={s.marker(ROLE_COLOR[g.role])} />
                <span style={s.label}>{t(ROLE_LABEL_KEY[g.role])}</span>
                <span style={s.spacer} />
                {withFindings > 0 && (
                  <span style={s.findingsCount} title={t("smartDiff.filesWithFindings", { count: withFindings })}>
                    <span style={s.findingsDot} />
                    {withFindings}
                  </span>
                )}
                <span style={s.filesCount}>{t("smartDiff.filesCount", { count: g.files.length })}</span>
              </div>
              {isOpen && (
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
