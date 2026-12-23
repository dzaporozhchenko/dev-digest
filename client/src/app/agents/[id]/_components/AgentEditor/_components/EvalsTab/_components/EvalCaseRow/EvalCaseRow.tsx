"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, IconBtn } from "@devdigest/ui";
import type { AgentEvalCase } from "@devdigest/shared";
import { countKinds } from "../../helpers";
import { s } from "../../styles";

const STATUS = {
  pass: { icon: Icon.CheckCircle, color: "var(--ok)", key: "statusPass" },
  fail: { icon: Icon.XCircle, color: "var(--crit)", key: "statusFail" },
  error: { icon: Icon.XCircle, color: "var(--crit)", key: "statusError" },
  never: { icon: Icon.Dot, color: "var(--text-muted)", key: "statusNever" },
} as const;

export function EvalCaseRow({
  evalCase,
  onEdit,
  onDelete,
  deleting,
}: {
  evalCase: AgentEvalCase;
  onEdit: () => void;
  onDelete: () => void;
  deleting?: boolean;
}) {
  const t = useTranslations("evalsTab.case");
  const [confirming, setConfirming] = useState(false);
  const last = evalCase.last_result;
  const m = STATUS[last?.status ?? "never"];
  const StatusIcon = m.icon;
  const k = countKinds(evalCase);
  return (
    <div style={s.row}>
      <StatusIcon size={15} style={{ color: m.color, flexShrink: 0 }} aria-label={t(m.key)} role="img" />
      <div style={s.rowMain}>
        <div className="mono" style={s.rowName}>
          {evalCase.name}
        </div>
        <div style={s.rowResult}>{last?.summary ?? t("never")}</div>
      </div>
      <Badge color="var(--text-muted)">{t("expectation", k)}</Badge>
      <div style={s.rowActions}>
        {confirming ? (
          <>
            <span style={s.confirmText}>{t("confirmDelete")}</span>
            <Button kind="danger" size="sm" loading={deleting} onClick={onDelete}>
              {t("confirm")}
            </Button>
            <Button kind="ghost" size="sm" onClick={() => setConfirming(false)}>
              {t("cancel")}
            </Button>
          </>
        ) : (
          <>
            <IconBtn icon="Edit" label={t("edit")} size={26} onClick={onEdit} />
            <IconBtn icon="Trash" label={t("delete")} size={26} danger onClick={() => setConfirming(true)} />
          </>
        )}
      </div>
    </div>
  );
}
