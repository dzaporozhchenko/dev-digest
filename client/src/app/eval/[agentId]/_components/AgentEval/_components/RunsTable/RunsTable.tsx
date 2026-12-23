"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { isActive, pct, usd } from "@/lib/eval-metrics";
import { canCompare } from "../../helpers";
import { s } from "../../styles";

const COLS = ["startedAt", "status", "version", "model", "dataset", "recall", "precision", "citation", "invalid", "pass", "cost"] as const;

export function RunsTable({
  runs,
  selected,
  onSelect,
  onCompare,
}: {
  runs: EvalRunSummary[];
  selected: string[];
  onSelect: (id: string, on: boolean) => void;
  onCompare: () => void;
}) {
  const t = useTranslations("evalAgent.runs");
  const chosen = runs.filter((r) => selected.includes(r.id));
  return (
    <section>
      <div style={s.runsHead}>
        <span style={s.runsTitle}>{t("title")}</span>
        {selected.length > 0 && <span style={s.muted}>{t("selected", { count: selected.length })}</span>}
        <div style={s.actions}>
          <Button kind="primary" size="sm" icon="GitMerge" disabled={!canCompare(chosen)} onClick={onCompare}>
            {t("compare")}
          </Button>
        </div>
      </div>
      {runs.length === 0 ? (
        <div style={s.muted}>{t("empty")}</div>
      ) : (
        <div style={s.tableWrap}>
          <table style={s.table}>
            <thead>
              <tr>
                <th style={s.th} />
                {COLS.map((c) => (
                  <th key={c} style={s.th}>
                    {t(`cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const when = r.started_at.slice(0, 16).replace("T", " ");
                return (
                  <tr key={r.id}>
                    <td style={s.td}>
                      <Checkbox
                        checked={selected.includes(r.id)}
                        onChange={(on) => onSelect(r.id, on)}
                        label={<span style={s.srOnly}>{t("select", { when })}</span>}
                      />
                    </td>
                    <td className="mono" style={s.td}>{when}</td>
                    <td style={s.td}>
                      <Badge>{t(`status.${r.status}`)}</Badge>
                      {isActive(r) && (
                        <span style={{ ...s.muted, marginLeft: 6 }}>
                          {t("progress", { done: r.cases_completed, total: r.cases_total })}
                        </span>
                      )}
                    </td>
                    <td className="mono" style={s.td}>v{r.agent_version}</td>
                    <td className="mono" style={s.td}>{r.model}</td>
                    <td className="mono" style={s.td}>{r.dataset_version}</td>
                    <td style={s.td}>{pct(r.recall)}</td>
                    <td style={s.td}>{pct(r.precision)}</td>
                    <td style={s.td}>{pct(r.citation_rate)}</td>
                    <td style={s.td}>{r.invalid_citations}</td>
                    <td style={s.td}>{r.passed}/{r.cases_total}</td>
                    <td className="mono" style={s.td}>{usd(r.cost_usd)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
