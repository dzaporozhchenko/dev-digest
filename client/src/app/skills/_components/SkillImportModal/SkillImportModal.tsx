/* SkillImportModal — upload a .md / .zip → server parses it into a preview
   (nothing stored) → user reviews/edits → Save creates the skill. Scripts and
   other archive files are only listed: never run, never stored. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Modal } from "@devdigest/ui";
import type { SkillDetail, SkillImportPreview } from "@devdigest/shared";
import { useCreateSkill, useImportSkillPreview } from "../../../../lib/hooks/skills";
import { useToast } from "../../../../lib/toast";
import { SkillForm } from "../SkillForm";
import { ACCEPT } from "./constants";
import { s } from "./styles";

export function SkillImportModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported?: (skill: SkillDetail) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const parse = useImportSkillPreview();
  const create = useCreateSkill();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<SkillImportPreview | null>(null);
  const [dragOver, setDragOver] = React.useState(false);

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setPreview(null);
    parse.mutate(f, { onSuccess: setPreview });
  };

  const reset = () => {
    setFile(null);
    setPreview(null);
    parse.reset();
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <Modal width={760} title={t("import.title")} subtitle={t("import.subtitle")} onClose={onClose}>
      {!preview ? (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label={t("import.drop")}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pick(e.dataTransfer.files[0]);
            }}
            style={s.drop(dragOver)}
          >
            <Icon.Upload size={22} style={s.dropIcon} />
            <span style={s.dropTitle}>
              {parse.isPending && file ? t("import.parsing", { file: file.name }) : t("import.drop")}
            </span>
            <span style={s.dropHint}>{t("import.dropHint")}</span>
          </div>
          {parse.isError && file && (
            // The global mutation toast is transient; keep the reason next to the drop zone.
            <div role="alert" style={s.error}>
              <Icon.AlertOctagon size={14} style={s.errorIcon} />
              <span>
                {t("import.parseError", {
                  file: file.name,
                  message: parse.error?.message || t("import.parseErrorFallback"),
                })}
              </span>
            </div>
          )}
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            data-testid="skill-import-input"
            style={s.hiddenInput}
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </>
      ) : (
        <div style={s.stack}>
          <div style={s.row}>
            <span style={s.from}>
              <Icon.FileText size={13} /> {t("import.from", { file: preview.source_file })}
            </span>
            <Button kind="ghost" size="sm" icon="Upload" onClick={reset}>
              {t("import.back")}
            </Button>
          </div>

          <div style={s.trust}>
            <Icon.Shield size={15} style={s.trustIcon} />
            <span>{t("import.trust")}</span>
          </div>

          {preview.ignored_files.length > 0 && (
            <div style={s.box}>
              <div style={s.boxTitle}>{t("import.ignored", { count: preview.ignored_files.length })}</div>
              <ul style={s.list} data-testid="skill-import-ignored">
                {preview.ignored_files.map((f) => (
                  <li key={f} className="mono" style={s.listItem}>
                    <Icon.Lock size={11} /> {f}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {preview.warnings.length > 0 && (
            <div style={s.warnBox}>
              <div style={s.boxTitle}>{t("import.warnings")}</div>
              <ul style={s.list}>
                {preview.warnings.map((w) => (
                  <li key={w} style={s.listItem}>
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <SkillForm
            key={preview.source_file + preview.name}
            initial={{
              name: preview.name,
              description: preview.description,
              type: preview.type,
              body: preview.body,
            }}
            submitLabel={t("import.confirm")}
            pending={create.isPending}
            onCancel={onClose}
            onSubmit={(v) =>
              create.mutate(
                { ...v, source: "imported_file" },
                {
                  onSuccess: (skill) => {
                    toast.success(t("import.saved", { name: skill.name }));
                    onImported?.(skill);
                  },
                },
              )
            }
          />
        </div>
      )}
    </Modal>
  );
}
