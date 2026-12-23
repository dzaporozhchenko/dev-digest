"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, FormField, Icon, Modal, Tabs, TextInput, Textarea } from "@devdigest/ui";
import type { AgentEvalCase, AgentEvalCaseInput, EvalCaseDraft } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useCreateEvalCase, useUpdateEvalCase } from "@/lib/hooks/eval";
import { DiffView } from "./DiffView";
import { SKELETON, type EditorTab } from "./constants";
import { appendSkeleton, formatExpectations, parseExpectations } from "./helpers";
import { s } from "./styles";

export interface EvalCaseEditorProps {
  agentId: string;
  agentName: string;
  /** Saved case → PUT. Omit both `evalCase` and `draft` for an empty "New eval case". */
  evalCase?: AgentEvalCase;
  /** Prefill from a finding → POST on save (nothing is persisted before that). */
  draft?: EvalCaseDraft;
  onClose: () => void;
  onSaved?: (c: AgentEvalCase) => void;
  /** Called with the conflicting case id ("Open existing case"). */
  onOpenExisting?: (caseId: string) => void;
}

export function EvalCaseEditor({ agentId, agentName, evalCase, draft, onClose, onSaved, onOpenExisting }: EvalCaseEditorProps) {
  const t = useTranslations("evalCase");
  const init = evalCase ?? draft;
  const [name, setName] = useState(init?.name ?? "");
  const [diff, setDiff] = useState(init?.input_diff ?? "");
  const [title, setTitle] = useState(init?.input_meta.title ?? "");
  const [body, setBody] = useState(init?.input_meta.body ?? "");
  const [expText, setExpText] = useState(formatExpectations(init?.expectations ?? []));
  const [tab, setTab] = useState<EditorTab>("diff");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const create = useCreateEvalCase(agentId);
  const update = useUpdateEvalCase();

  const expectations = parseExpectations(expText);
  const needsConfirm = !!draft?.requires_confirmation;
  const existingId = draft?.existing_case_id ?? (error instanceof ApiError && error.status === 409
    ? ((error.details as { case_id?: string } | undefined)?.case_id ?? null)
    : null);
  const saving = create.isPending || update.isPending;
  const canSave = !!expectations && !saving && (!needsConfirm || confirmed) && !draft?.existing_case_id;

  const save = () => {
    if (!expectations) return;
    const input: AgentEvalCaseInput = {
      name,
      input_diff: diff,
      input_meta: { title, body: body || null },
      expectations,
      ...(draft ? { source_finding_id: draft.source_finding_id } : {}),
    };
    setError(null);
    // Errors are shown inline; all form state stays in this component so input survives (AC-11).
    const opts = { onSuccess: (c: AgentEvalCase) => { onSaved?.(c); onClose(); }, onError: (e: Error) => setError(e) };
    if (evalCase) update.mutate({ id: evalCase.id, input }, opts);
    else create.mutate(input, opts);
  };

  const last = evalCase?.last_result;

  return (
    <Modal
      width={920}
      title={name ? t("title", { name }) : t("titleNew")}
      subtitle={t("subtitle", { agent: draft?.agent_name ?? agentName })}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          {needsConfirm && (
            <div style={s.confirm}>
              <Checkbox checked={confirmed} onChange={setConfirmed} label={t("confirmNotFlag")} />
            </div>
          )}
          <Button kind="ghost" onClick={onClose}>{t("cancel")}</Button>
          {existingId && onOpenExisting ? (
            <Button kind="primary" onClick={() => onOpenExisting(existingId)}>{t("openExisting")}</Button>
          ) : (
            <Button kind="primary" icon="Check" disabled={!canSave} onClick={save}>
              {saving ? t("saving") : t("save")}
            </Button>
          )}
        </div>
      }
    >
      <div style={s.grid}>
        <div style={s.left}>
          <div style={s.pad}>
            <FormField label={t("name")} required>
              <TextInput aria-label={t("name")} mono value={name} onChange={setName} placeholder={t("namePlaceholder")} />
            </FormField>
          </div>
          <div style={s.inputLabel}>{t("input")}</div>
          {/* Not a <form>: Tabs buttons would submit it. */}
          <Tabs
            tabs={[{ key: "diff", label: t("tabs.diff") }, { key: "meta", label: t("tabs.meta") }]}
            value={tab}
            onChange={(k) => setTab(k as EditorTab)}
            pad="0 16px"
          />
          <div style={s.tabBody}>
            {tab === "diff" &&
              (draft ? (
                <DiffView diff={diff} />
              ) : (
                <Textarea mono rows={16} value={diff} onChange={setDiff} placeholder={t("diffPlaceholder")} />
              ))}
            {tab === "meta" && (
              <>
                <FormField label={t("metaTitle")}>
                  <TextInput value={title} onChange={setTitle} />
                </FormField>
                <FormField label={t("metaBody")}>
                  <Textarea rows={6} value={body} onChange={setBody} />
                </FormField>
              </>
            )}
          </div>
        </div>
        <div style={s.right}>
          <div style={s.expHead}>
            <span style={s.expLabel}>{t("expected")}</span>
            {needsConfirm && <Badge>{t("draft")}</Badge>}
            {expectations ? (
              <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">{t("validJson")}</Badge>
            ) : (
              <Badge color="var(--crit)" icon="XCircle">{t("invalidJson")}</Badge>
            )}
            <div style={s.expActions}>
              <Button kind="ghost" size="sm" icon="Plus" onClick={() => setExpText((x) => appendSkeleton(x, SKELETON))}>
                {t("skeleton")}
              </Button>
            </div>
          </div>
          <textarea
            aria-label={t("expected")}
            spellCheck={false}
            style={s.expArea}
            value={expText}
            onChange={(e) => setExpText(e.target.value)}
          />
          {draft?.diff_trimmed_to && <div style={s.notice}>{t("trimmed", { file: draft.diff_trimmed_to })}</div>}
          {existingId && <div style={s.notice}>{t("existingHint")}</div>}
          {error && <div role="alert" style={s.error}>{error.message || t("saveError")}</div>}
          {last && (
            <div style={s.strip(last.status === "pass")}>
              <Icon.CheckCircle size={16} style={{ color: last.status === "pass" ? "var(--ok)" : "var(--crit)" }} />
              <span>
                <b style={{ color: "var(--text-primary)" }}>{t(`lastRun.${last.status}`)}</b> · {last.summary}
              </span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
