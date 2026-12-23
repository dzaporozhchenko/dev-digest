"use client";

import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { EvalRunDetail } from "@devdigest/shared";
import { useEvalRun } from "@/lib/hooks/eval";
import { delta, pct, tone, usd } from "@/lib/eval-metrics";
import { configChanges, lineDiff } from "../../helpers";
import { s, TONE_COLOR } from "../../styles";

function MetricCard({
  label,
  oldText,
  newText,
  d,
  deltaText,
  higherIsBetter,
}: {
  label: string;
  oldText: string;
  newText: string;
  d: number | null;
  deltaText: string;
  higherIsBetter: boolean;
}) {
  const color = TONE_COLOR[tone(d, higherIsBetter)];
  return (
    <div style={s.card}>
      <div style={s.cardLabel}>{label}</div>
      <div style={s.cardVals}>
        <span style={s.cardOld}>{oldText}</span>
        <span aria-hidden>→</span>
        <span style={{ ...s.cardNew, color }}>{newText}</span>
        {d != null && <span style={{ fontSize: 12, color }}>{deltaText}</span>}
      </div>
    </div>
  );
}

const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "±");

function Body({ a, b }: { a: EvalRunDetail; b: EvalRunDetail }) {
  const t = useTranslations("evalAgent.compare");
  const dRecall = delta(a.recall, b.recall);
  const dPrec = delta(a.precision, b.precision);
  const dCit = delta(a.citation_rate, b.citation_rate);
  const dCost = delta(a.cost_usd, b.cost_usd);
  const pts = (d: number | null) => (d == null ? "" : `${sign(d)}${Math.abs(Math.round(d * 100))}pt`);
  const diff = lineDiff(a.config.system_prompt, b.config.system_prompt);
  const promptSame = a.config.system_prompt === b.config.system_prompt;
  const changes = configChanges(a.config, b.config);
  return (
    <>
      {a.dataset_version !== b.dataset_version && (
        <div role="alert" style={s.warn}>
          {t("datasetWarning", { old: a.dataset_version, new: b.dataset_version })}
        </div>
      )}
      <div style={s.cards}>
        <MetricCard label={t("recall")} oldText={pct(a.recall)} newText={pct(b.recall)} d={dRecall} deltaText={pts(dRecall)} higherIsBetter />
        <MetricCard label={t("precision")} oldText={pct(a.precision)} newText={pct(b.precision)} d={dPrec} deltaText={pts(dPrec)} higherIsBetter />
        <MetricCard label={t("citation")} oldText={pct(a.citation_rate)} newText={pct(b.citation_rate)} d={dCit} deltaText={pts(dCit)} higherIsBetter />
        <MetricCard
          label={t("cost")}
          oldText={usd(a.cost_usd)}
          newText={usd(b.cost_usd)}
          d={dCost}
          deltaText={dCost == null ? "" : `${sign(dCost)}${usd(Math.abs(dCost))}`}
          higherIsBetter={false}
        />
      </div>
      <div style={{ ...s.section, paddingBottom: 0 }}>
        <div style={s.cardSub}>
          {t("invalid")}: {a.invalid_citations} → {b.invalid_citations} · {t("pass")}: {a.passed}/{a.cases_total} → {b.passed}/{b.cases_total}
        </div>
      </div>
      <div style={s.section}>
        <div style={s.cardLabel}>{t("promptDiff")}</div>
        {changes.length > 0 && (
          <ul aria-label={t("configChanges")} style={s.changes}>
            {changes.map((c) => (
              <li key={c.field}>{t("change", { ...c })}</li>
            ))}
          </ul>
        )}
        {promptSame ? (
          <div style={{ ...s.cardSub, marginTop: 8 }}>{t("unchanged")}</div>
        ) : (
          <>
            <div style={s.legend}>
              <span style={{ color: "var(--crit)" }}>{t("old", { version: a.agent_version })}</span>
              <span style={{ color: "var(--ok)" }}>{t("new", { version: b.agent_version })}</span>
            </div>
            <pre className="mono" style={s.diff}>
              {diff.map((l, i) => (
                <div
                  key={i}
                  data-diff={l.type}
                  style={{ background: l.type === "add" ? "var(--code-add)" : l.type === "del" ? "var(--code-del)" : undefined }}
                >
                  {`${l.type === "add" ? "+ " : l.type === "del" ? "- " : "  "}${l.text}`}
                </div>
              ))}
            </pre>
          </>
        )}
      </div>
    </>
  );
}

export function CompareRunsModal({ runIds, onClose }: { runIds: [string, string]; onClose: () => void }) {
  const t = useTranslations("evalAgent.compare");
  const r0 = useEvalRun(runIds[0]);
  const r1 = useEvalRun(runIds[1]);
  const loaded = r0.data && r1.data;
  // older → newer
  const [a, b] = loaded
    ? r0.data!.started_at <= r1.data!.started_at
      ? [r0.data!, r1.data!]
      : [r1.data!, r0.data!]
    : [];
  return (
    <Modal
      width={900}
      title={a && b ? t("title", { old: a.agent_version, new: b.agent_version }) : t("subtitle")}
      subtitle={a && b ? t("subtitle") : undefined}
      onClose={onClose}
      footer={<Button kind="secondary" onClick={onClose}>{t("close")}</Button>}
    >
      {a && b ? (
        <Body a={a} b={b} />
      ) : (
        <div style={s.section}>{r0.isError || r1.isError ? t("failed") : t("loading")}</div>
      )}
    </Modal>
  );
}
