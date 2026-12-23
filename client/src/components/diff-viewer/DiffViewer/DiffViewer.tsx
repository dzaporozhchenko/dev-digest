/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as a list of collapsible FileCards.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrFile } from "@/lib/types";
import { type DiffCommentApi } from "../comments";
import type { DiffFindingsApi } from "../findings";
import { s } from "../styles";
import type { DiffTarget } from "../constants";
import { FileCard } from "../FileCard";

export function DiffViewer({
  files,
  commenting,
  findings,
  collapsed,
  target,
}: {
  files: PrFile[];
  commenting?: DiffCommentApi;
  /** Review findings to mark and render in the diff (Smart Diff). */
  findings?: DiffFindingsApi;
  /** Start every file card collapsed, regardless of size. */
  collapsed?: boolean;
  /** Deep-link target: its file card opens, scrolls into view and flashes. */
  target?: DiffTarget | null;
}) {
  const t = useTranslations("shell");
  if (!files || files.length === 0) {
    return <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>;
  }
  return (
    <div style={s.list}>
      {files.map((f, i) => (
        <FileCard key={i} file={f} commenting={commenting} findings={findings} collapsed={collapsed}
          focusLine={target && target.file === f.path ? target.line : undefined}
        />
      ))}
    </div>
  );
}
