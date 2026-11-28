/* ConventionSkillModal — build a skill from ACCEPTED conventions only.
   Step 1: pick which accepted conventions go in (unticked ones stay accepted,
   so a second skill can be built from them). Step 2: edit the name,
   description and Markdown body before saving; Cancel saves nothing. The
   server stores it as type `convention`, source `extracted`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon, Modal } from "@devdigest/ui";
import type { Convention, SkillDetail } from "@devdigest/shared";
import { useCreateConventionSkill, useSkills } from "../../../../../../lib/hooks";
import { useToast } from "../../../../../../lib/toast";
import { SkillForm, type SkillFormValues } from "../../../../../skills/_components/SkillForm";
import { buildSkillBody, defaultSkillName } from "./helpers";
import { SKILL_DESCRIPTION_MAX } from "./constants";
import { s } from "./styles";

export function ConventionSkillModal({
  repoId,
  repoName,
  repoFullName,
  accepted,
  onClose,
  onSaved,
}: {
  repoId: string;
  repoName: string;
  repoFullName: string;
  /** Accepted conventions — the only ones offered. */
  accepted: Convention[];
  onClose: () => void;
  onSaved?: (skill: SkillDetail) => void;
}) {
  const t = useTranslations("conventions.modal");
  const toast = useToast();
  const skills = useSkills();
  const create = useCreateConventionSkill(repoId);
  const [step, setStep] = React.useState<"pick" | "edit">("pick");
  const [picked, setPicked] = React.useState<Set<string>>(() => new Set(accepted.map((c) => c.id)));

  const chosen = accepted.filter((c) => picked.has(c.id));
  const toggle = (id: string) => (on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const taken = React.useMemo(() => new Set((skills.data ?? []).map((sk) => sk.name)), [skills.data]);
  // Built once when entering the edit step, so typing is never overwritten.
  const [initial, setInitial] = React.useState<SkillFormValues | null>(null);
  const goEdit = () => {
    setInitial({
      name: defaultSkillName(repoName, taken),
      description: t("defaultDescription", { repo: repoFullName, count: chosen.length }).slice(
        0,
        SKILL_DESCRIPTION_MAX,
      ),
      type: "convention",
      body: buildSkillBody(
        { title: t("bodyTitle", { repo: repoFullName }), intro: t("bodyIntro"), evidence: t("bodyEvidence") },
        chosen,
      ),
    });
    setStep("edit");
  };

  return (
    <Modal
      width={760}
      title={t("title")}
      subtitle={t("subtitle")}
      onClose={onClose}
      footer={
        step === "pick" ? (
          <div style={s.footer}>
            <span style={s.count}>{t("selected", { count: chosen.length })}</span>
            <Button kind="primary" iconRight="ArrowRight" disabled={chosen.length === 0} onClick={goEdit}>
              {t("next")}
            </Button>
          </div>
        ) : undefined
      }
    >
      {step === "pick" ? (
        <div style={s.stack}>
          <div>
            <div style={s.pickTitle}>{t("pickTitle")}</div>
            <div style={s.hint}>{t("pickHint")}</div>
          </div>
          <div style={s.list} data-testid="convention-skill-pick">
            {accepted.map((c) => (
              <Checkbox
                key={c.id}
                checked={picked.has(c.id)}
                onChange={toggle(c.id)}
                label={
                  <span>
                    {c.rule} <span className="mono" style={s.path}>{c.evidence_path}</span>
                  </span>
                }
              />
            ))}
          </div>
        </div>
      ) : initial ? (
        <div style={s.stack}>
          <div>
            <Button kind="ghost" size="sm" icon="ChevronLeft" onClick={() => setStep("pick")}>
              {t("back")}
            </Button>
          </div>
          {create.isError && (
            <div role="alert" style={s.error}>
              <Icon.AlertOctagon size={14} />
              <span>{t("saveError", { message: create.error?.message ?? "" })}</span>
            </div>
          )}
          <SkillForm
            initial={initial}
            lockType
            submitLabel={t("save")}
            pending={create.isPending}
            onCancel={onClose}
            onSubmit={(v) =>
              create.mutate(
                {
                  name: v.name,
                  description: v.description,
                  body: v.body,
                  convention_ids: chosen.map((c) => c.id),
                },
                {
                  onSuccess: (skill) => {
                    toast.success(t("saved", { name: skill.name }));
                    onSaved?.(skill);
                  },
                },
              )
            }
          />
        </div>
      ) : null}
    </Modal>
  );
}
