/* SkillForm — name / description / type / markdown body, with a Write/Preview
   toggle for the body. Shared by create, edit and the import confirmation. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Markdown, SelectInput, Tabs, TextInput, Textarea } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { SKILL_NAME_PATTERN, SKILL_TYPES, type SkillFormValues } from "./constants";
import { s } from "./styles";

export function SkillForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
  lockType,
}: {
  initial: SkillFormValues;
  submitLabel: string;
  pending?: boolean;
  /** Hide the type picker — the caller fixes the type (e.g. extracted conventions). */
  lockType?: boolean;
  onSubmit: (values: SkillFormValues) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("skills");
  const [v, setV] = React.useState<SkillFormValues>(initial);
  const [mode, setMode] = React.useState<"write" | "preview">("write");
  const set = <K extends keyof SkillFormValues>(k: K) => (val: SkillFormValues[K]) =>
    setV((p) => ({ ...p, [k]: val }));

  const nameValid = SKILL_NAME_PATTERN.test(v.name);
  const canSubmit =
    nameValid && v.description.trim().length > 0 && v.body.trim().length > 0 && !pending;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) onSubmit({ ...v, description: v.description.trim(), body: v.body.trim() });
      }}
    >
      <FormField
        label={t("editor.name")}
        required
        hint={v.name && !nameValid ? <span style={s.error}>{t("editor.invalidName")}</span> : t("editor.nameHint")}
      >
        <TextInput
          aria-label={t("editor.name")}
          value={v.name}
          onChange={set("name")}
          placeholder={t("editor.namePlaceholder")}
          mono
        />
      </FormField>
      <FormField label={t("editor.description")} required hint={t("editor.descriptionHint")}>
        <Textarea
          value={v.description}
          onChange={set("description")}
          placeholder={t("editor.descriptionPlaceholder")}
          rows={2}
        />
      </FormField>
      {!lockType && (
        <FormField label={t("editor.type")}>
          <SelectInput
            value={v.type}
            onChange={(x) => set("type")(x as SkillType)}
            options={SKILL_TYPES.map((ty) => ({ value: ty, label: t(`type.${ty}`) }))}
          />
        </FormField>
      )}
      <FormField
        label={t("editor.body")}
        required
        hint={t("editor.bodyHint")}
        right={
          // Tabs renders <button>s without type="button"; inside this <form> they
          // would submit (and save) on click. Cancel the default action in the
          // capture phase — the tab's own onClick still switches the mode.
          <span onClickCapture={(e) => e.preventDefault()}>
            <Tabs
              tabs={[
                { key: "write", label: t("editor.write") },
                { key: "preview", label: t("editor.preview") },
              ]}
              value={mode}
              onChange={(m) => setMode(m as "write" | "preview")}
              pad="0"
            />
          </span>
        }
      >
        {mode === "write" ? (
          <Textarea value={v.body} onChange={set("body")} placeholder={t("editor.bodyPlaceholder")} rows={14} mono />
        ) : (
          <div style={s.preview}>
            <Markdown>{v.body}</Markdown>
          </div>
        )}
      </FormField>
      <div style={s.actions}>
        <Button kind="primary" icon="Check" type="submit" disabled={!canSubmit}>
          {pending ? t("editor.saving") : submitLabel}
        </Button>
        {onCancel && (
          <Button kind="ghost" type="button" onClick={onCancel}>
            {t("editor.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
