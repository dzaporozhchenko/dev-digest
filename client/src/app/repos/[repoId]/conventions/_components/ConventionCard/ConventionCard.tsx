/* ConventionCard — one extracted convention: the rule (editable), its evidence
   (file + real snippet, linked to GitHub), confidence, and accept / reject.
   Ported from ConventionCard in screen_conv_conf.jsx. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, IconBtn, MonoLink, ProgressBar, Textarea } from "@devdigest/ui";
import type { Convention, ConventionPatch } from "@devdigest/shared";
import { useToast } from "../../../../../../lib/toast";
import { RULE_MAX } from "./constants";
import { confidenceColor, confidencePct, evidenceUrl } from "./helpers";
import { s } from "./styles";

export function ConventionCard({
  convention: c,
  repoFullName,
  branch,
  pending,
  onPatch,
}: {
  convention: Convention;
  repoFullName: string;
  branch: string;
  /** A patch for this card is in flight. */
  pending?: boolean;
  onPatch: (patch: ConventionPatch) => void;
}) {
  const t = useTranslations("conventions.card");
  const toast = useToast();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(c.rule);

  const draftValid = draft.trim().length > 0 && draft.trim().length <= RULE_MAX;
  const startEdit = () => {
    setDraft(c.rule);
    setEditing(true);
  };
  const saveEdit = () => {
    if (!draftValid) return;
    if (draft.trim() !== c.rule) onPatch({ rule: draft.trim() });
    setEditing(false);
  };

  const label =
    c.evidence_line_start != null && c.evidence_line_end != null && c.evidence_line_end !== c.evidence_line_start
      ? t("lines", { path: c.evidence_path, start: c.evidence_line_start, end: c.evidence_line_end })
      : c.evidence_line_start != null
        ? t("line", { path: c.evidence_path, start: c.evidence_line_start })
        : c.evidence_path;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(c.evidence_snippet);
      toast.success(t("copied"));
    } catch {
      /* clipboard blocked — nothing to do */
    }
  };

  return (
    <article style={s.card(c.status === "rejected")} aria-label={c.rule} data-status={c.status}>
      <div style={s.row}>
        <div style={s.main}>
          {editing ? (
            <div>
              <Textarea value={draft} onChange={setDraft} rows={2} />
              <div style={s.editActions}>
                <Button kind="primary" size="sm" icon="Check" onClick={saveEdit} disabled={!draftValid}>
                  {t("save")}
                </Button>
                <Button kind="ghost" size="sm" onClick={() => setEditing(false)}>
                  {t("cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <div style={s.ruleRow}>
              <div style={s.rule}>{c.rule}</div>
              {c.status === "accepted" && (
                <Badge color="var(--ok)" icon="Check">
                  {t("accepted")}
                </Badge>
              )}
              {c.status === "rejected" && <Badge icon="X">{t("rejected")}</Badge>}
            </div>
          )}

          <div style={s.evidence}>
            <div style={s.evidenceHead}>
              <span style={s.pathWrap} title={t("openOnGithub", { path: c.evidence_path })}>
                <MonoLink href={evidenceUrl(repoFullName, branch, c)}>{label}</MonoLink>
                <Icon.ExternalLink size={11} style={s.extIcon} />
              </span>
              <IconBtn icon="Copy" label={t("copy")} size={22} onClick={copy} />
            </div>
            <pre className="mono" style={s.snippet}>
              {c.evidence_snippet}
            </pre>
          </div>

          <div style={s.confRow}>
            <span style={s.confLabel}>{t("confidence")}</span>
            <div style={s.confBar}>
              <ProgressBar value={c.confidence * 100} height={5} color={confidenceColor(c.confidence)} />
            </div>
            <span className="mono tnum" style={s.confNum}>
              {confidencePct(c.confidence)}
            </span>
          </div>
        </div>

        <div style={s.actions}>
          {c.status === "pending" && (
            <>
              <Button
                kind="primary"
                size="sm"
                icon="Sparkles"
                full
                loading={pending}
                disabled={pending}
                onClick={() => onPatch({ status: "accepted" })}
              >
                {pending ? t("accepting") : t("acceptAsSkill")}
              </Button>
              <Button kind="ghost" size="sm" icon="Edit" full onClick={startEdit} disabled={editing}>
                {t("edit")}
              </Button>
              <Button
                kind="ghost"
                size="sm"
                icon="X"
                full
                disabled={pending}
                onClick={() => onPatch({ status: "rejected" })}
              >
                {t("reject")}
              </Button>
            </>
          )}
          {c.status === "accepted" && (
            <>
              <Button kind="ghost" size="sm" icon="Edit" full onClick={startEdit} disabled={editing}>
                {t("edit")}
              </Button>
              <Button
                kind="ghost"
                size="sm"
                icon="RefreshCw"
                full
                disabled={pending}
                onClick={() => onPatch({ status: "pending" })}
              >
                {t("undo")}
              </Button>
            </>
          )}
          {c.status === "rejected" && (
            <Button
              kind="ghost"
              size="sm"
              icon="RefreshCw"
              full
              disabled={pending}
              onClick={() => onPatch({ status: "pending" })}
            >
              {t("restore")}
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
