/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES, TARGET_HIGHLIGHT_MS } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionByKey,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { UnanchoredFindings } from "../UnanchoredFindings";
import type { DiffFindingsApi } from "../findings";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Findings anchored to a given parsed line (findings are keyed `RIGHT:<start_line>`). */
function findingsForLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  if (matched.size === 0) return [];
  const out: FindingRecord[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

export function FileCard({
  file,
  commenting,
  findings,
  collapsed,
  focusLine,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingsApi;
  /** Start collapsed regardless of size (Smart Diff docs / boilerplate groups) —
   *  unless the file has review findings, which open it (as in the prototype). */
  collapsed?: boolean;
  /** `undefined` → not the deep-link target; `null` → target file without a line. */
  focusLine?: number | null;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(() =>
    focusLine !== undefined ||
    (collapsed
      ? (findings?.findings ?? []).some((f) => f.file === file.path)
      : (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES)
  );
  const headerRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const handled = React.useRef<number | null | undefined>(undefined);
  // Highlighted target: a line number, "header" (line not rendered / no line) or none.
  const [lit, setLit] = React.useState<number | "header" | null>(null);
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  // Same split for the review findings: anchored to a rendered line vs. not in the patch.
  const allFindings = findings?.findings;
  const { matchedFindings, unanchored, fileFindingCount } = React.useMemo(() => {
    const forFile = (allFindings ?? []).filter((f) => f.file === file.path);
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    const { matched: m, unmatched } = partitionByKey(
      forFile,
      (f) => `RIGHT:${f.start_line}`,
      renderedKeys,
    );
    return { matchedFindings: m, unanchored: unmatched, fileFindingCount: forFile.length };
  }, [allFindings, file.path, lines]);

  // Deep link: force open, then scroll + focus + flash once per target.
  React.useEffect(() => {
    if (focusLine === undefined) {
      handled.current = undefined;
      return;
    }
    setOpen(true);
  }, [focusLine]);
  React.useEffect(() => {
    if (focusLine === undefined || !open || handled.current === focusLine) return;
    handled.current = focusLine;
    const lineEl =
      focusLine === null ? null : bodyRef.current?.querySelector<HTMLElement>(`[data-new-line="${focusLine}"]`);
    const el = lineEl ?? headerRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
    setLit(lineEl ? focusLine : "header");
    const timer = setTimeout(() => setLit(null), TARGET_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [focusLine, open, lines]);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div style={s.fileCard}>
      <div
        ref={headerRef}
        tabIndex={-1}
        data-testid="file-header"
        onClick={() => setOpen((o) => !o)}
        style={lit === "header" ? { ...s.fileHeader, outline: "2px solid var(--accent)", outlineOffset: -2 } : s.fileHeader}
      >
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {findings && fileFindingCount > 0 && (
          <span
            role="img"
            data-testid="file-finding-dot"
            title={findings.labels.fileDot}
            aria-label={findings.labels.fileDot}
            style={s.findingDot}
          />
        )}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div ref={bodyRef} style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                findings={findings}
                lineFindings={findingsForLine(ln, matchedFindings)}
                highlighted={lit !== null && lit === ln.newNo}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && findings.show && <UnanchoredFindings findings={unanchored} api={findings} />}
        </div>
      )}
    </div>
  );
}
