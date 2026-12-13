/* SkillDrawer — side panel for one skill: read-only preview (rendered body,
   toggle, version, agents, Project Context docs to use), and edit mode; with no skill it is the create form. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Drawer, Icon, Markdown, Toggle } from "@devdigest/ui";
import type { SkillDetail } from "@devdigest/shared";
import { useCreateSkill, useDeleteSkill, useUpdateSkill } from "../../../../lib/hooks/skills";
import { useToast } from "../../../../lib/toast";
import { SkillTypeBadge } from "../../../../components/skill-type-badge";
import { ContextDocsPicker } from "../../../../components/context-docs";
import { EMPTY_SKILL, SkillForm, type SkillFormValues } from "../SkillForm";
import { THIRD_PARTY_SOURCES } from "./constants";
import { s } from "./styles";

export function SkillDrawer({
  skill,
  onClose,
  onCreated,
}: {
  /** The skill to preview/edit; undefined = create a new one. */
  skill?: SkillDetail;
  onClose: () => void;
  onCreated?: (skill: SkillDetail) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const create = useCreateSkill();
  const update = useUpdateSkill();
  const del = useDeleteSkill();
  const [editing, setEditing] = React.useState(!skill);

  // Switching to another card leaves edit mode.
  React.useEffect(() => setEditing(!skill), [skill?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!skill) {
    return (
      <Drawer width={640} title={t("editor.createTitle")} onClose={onClose}>
        <SkillForm
          initial={EMPTY_SKILL}
          submitLabel={t("editor.save")}
          pending={create.isPending}
          onCancel={onClose}
          onSubmit={(v) =>
            create.mutate(
              { ...v, source: "manual" },
              {
                onSuccess: (created) => {
                  toast.success(t("editor.created", { name: created.name }));
                  onCreated?.(created);
                },
              },
            )
          }
        />
      </Drawer>
    );
  }

  const save = (v: SkillFormValues) =>
    update.mutate(
      { id: skill.id, patch: v },
      {
        onSuccess: (saved) => {
          toast.success(t("editor.saved", { version: saved.version }));
          setEditing(false);
        },
      },
    );

  const remove = () => {
    if (!window.confirm(t("preview.deleteConfirm", { name: skill.name }))) return;
    del.mutate(skill.id, {
      onSuccess: () => {
        toast.success(t("preview.deleted"));
        onClose();
      },
    });
  };

  return (
    <Drawer
      width={640}
      title={<span className="mono">{skill.name}</span>}
      subtitle={editing ? t("editor.editTitle") : undefined}
      onClose={onClose}
    >
      {editing ? (
        <SkillForm
          initial={{ name: skill.name, description: skill.description, type: skill.type, body: skill.body }}
          submitLabel={t("editor.save")}
          pending={update.isPending}
          onCancel={() => setEditing(false)}
          onSubmit={save}
        />
      ) : (
        <div style={s.stack}>
          <div style={s.metaRow}>
            <SkillTypeBadge type={skill.type} />
            <Badge mono>{t("preview.version", { version: skill.version })}</Badge>
            <span style={s.muted}>
              <Icon.Cpu size={12} /> {t("preview.agents", { count: skill.agent_count })}
            </span>
            <label style={s.toggle}>
              {t("preview.enabled")}
              <Toggle
                on={skill.enabled}
                onChange={(enabled) => update.mutate({ id: skill.id, patch: { enabled } })}
                size={15}
              />
            </label>
          </div>
          {!skill.enabled && <p style={s.muted}>{t("preview.disabledHint")}</p>}
          {THIRD_PARTY_SOURCES.has(skill.source) && (
            <div style={s.notice}>
              <Icon.AlertTriangle size={14} style={s.noticeIcon} />
              <span>{t("preview.importedNotice")}</span>
            </div>
          )}
          <section>
            <h3 style={s.label}>{t("preview.description")}</h3>
            <p style={s.description}>{skill.description}</p>
          </section>
          <section>
            <h3 style={s.label}>{t("preview.body")}</h3>
            <div style={s.body}>
              <Markdown>{skill.body}</Markdown>
            </div>
          </section>
          <section data-testid="skill-project-context">
            <ContextDocsPicker
              variant="skill"
              saved={skill.context_docs ?? []}
              saving={update.isPending && update.variables?.patch.context_docs !== undefined}
              onSave={(paths) =>
                update.mutate(
                  { id: skill.id, patch: { context_docs: paths } },
                  { onSuccess: () => toast.success(t("preview.contextSaved")) },
                )
              }
            />
          </section>
          <div style={s.actions}>
            <Button kind="primary" icon="Edit" onClick={() => setEditing(true)}>
              {t("preview.edit")}
            </Button>
            <Button kind="danger" icon="Trash" onClick={remove} disabled={del.isPending}>
              {t("preview.delete")}
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  );
}
