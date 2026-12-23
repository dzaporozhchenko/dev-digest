"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Modal } from "@devdigest/ui";
import type { AgentEvalCase } from "@devdigest/shared";
import { useEvalDraft } from "@/lib/hooks/eval";
import { EvalCaseEditor } from "./EvalCaseEditor";
import { s } from "./styles";

/** Loads the draft for a finding, then opens the editor — or shows the reason it cannot (AC-5). */
export function EvalCaseFromFinding({
  findingId,
  onClose,
  onSaved,
  onOpenExisting,
}: {
  findingId: string;
  onClose: () => void;
  onSaved?: (c: AgentEvalCase) => void;
  onOpenExisting?: (caseId: string) => void;
}) {
  const t = useTranslations("evalCase");
  const { data, error, refetch } = useEvalDraft(findingId);

  if (data) {
    return (
      <EvalCaseEditor
        agentId={data.agent_id}
        agentName={data.agent_name}
        draft={data}
        onClose={onClose}
        onSaved={onSaved}
        onOpenExisting={onOpenExisting}
      />
    );
  }
  return (
    <Modal width={560} title={t("titleNew")} onClose={onClose}>
      <div style={s.center}>
        {error ? (
          <ErrorState title={t("loadErrorTitle")} body={error.message} onRetry={() => void refetch()} />
        ) : (
          t("loading")
        )}
      </div>
    </Modal>
  );
}
