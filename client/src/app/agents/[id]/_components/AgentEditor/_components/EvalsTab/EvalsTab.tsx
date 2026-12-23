"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent, AgentEvalCase } from "@devdigest/shared";
import { EvalCaseEditor } from "@/components/eval-case-editor";
import { useDeleteEvalCase, useEvalCases, useEvalRuns, useStartEvalRun } from "@/lib/hooks/eval";
import { notify } from "@/lib/toast";
import { EvalCaseRow } from "./_components/EvalCaseRow";
import { RunsTable } from "./_components/RunsTable";
import { CompareRunsModal } from "./_components/CompareRunsModal";
import { isActive } from "./helpers";
import { s } from "./styles";

type EditorState = { evalCase?: AgentEvalCase } | null;

export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("evalsTab");
  const cases = useEvalCases(agent.id);
  const runs = useEvalRuns(agent.id);
  const start = useStartEvalRun(agent.id);
  const del = useDeleteEvalCase();
  const [editor, setEditor] = useState<EditorState>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  const list = cases.data ?? [];
  const runList = runs.data ?? [];
  const passed = list.filter((c) => c.last_result?.status === "pass").length;
  const active = runList.some(isActive);
  // Disabled reason doubles as the tooltip (AC-35).
  const disabledReason = list.length === 0 ? t("disabledNoCases") : active ? t("disabledActive") : undefined;

  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <div style={s.wrap}>
      <div style={s.head}>
        <h2 style={s.title}>{t("title")}</h2>
        {/* "0 / N passing" before any run reads as N failures — show only once a case has a result. */}
        {list.some((c) => c.last_result) && (
          <Badge color="var(--ok)" bg="var(--ok-bg)">
            {t("passing", { passed, total: list.length })}
          </Badge>
        )}
        <div style={s.actions}>
          <span title={disabledReason}>
            <Button
              kind="secondary"
              size="sm"
              icon="Play"
              disabled={!!disabledReason}
              loading={start.isPending}
              onClick={() => start.mutate(undefined, { onError: () => notify.error(t("startFailed")) })}
            >
              {t("runEval")}
            </Button>
          </span>
          <Button kind="primary" size="sm" icon="Plus" onClick={() => setEditor({})}>
            {t("newCase")}
          </Button>
        </div>
      </div>

      {cases.isLoading ? (
        <Skeleton height={48} />
      ) : cases.isError ? (
        <ErrorState title={t("loadFailed")} onRetry={() => cases.refetch()} />
      ) : list.length === 0 ? (
        <div style={s.muted}>{t("empty")}</div>
      ) : (
        list.map((c) => (
          <EvalCaseRow
            key={c.id}
            evalCase={c}
            deleting={del.isPending && del.variables === c.id}
            onEdit={() => setEditor({ evalCase: c })}
            onDelete={() => del.mutate(c.id)}
          />
        ))
      )}
      <p style={s.help}>{t("help")}</p>

      <RunsTable runs={runList} selected={selected} onToggle={toggle} onCompare={() => setComparing(true)} />

      {editor && (
        <EvalCaseEditor
          agentId={agent.id}
          agentName={agent.name}
          evalCase={editor.evalCase}
          onClose={() => setEditor(null)}
          onSaved={() => setEditor(null)}
          onOpenExisting={(id) => setEditor({ evalCase: list.find((c) => c.id === id) })}
        />
      )}
      {comparing && selected.length === 2 && (
        <CompareRunsModal runIds={[selected[0]!, selected[1]!]} onClose={() => setComparing(false)} />
      )}
    </div>
  );
}
