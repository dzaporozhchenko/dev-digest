/* ContextDocsPicker — hand-pick Project Context documents for an agent (Context
   tab) or a skill ("Project context to use"). Lists the markdown docs found in
   the active repo's checkout: checkbox, path, type, filter and preview. The
   attached set is an ordered list of PATHS (order = position in the prompt's
   `## Project context` block); edits are a local draft until Save. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { useContextDocs } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { DocTypeBadge } from "./DocTypeBadge";
import { DocPreviewModal } from "./DocPreviewModal";
import {
  attachedTokens,
  matchesQuery,
  moveItem,
  pickerRows,
  sameList,
  serializeAttachments,
  togglePath,
} from "./helpers";
import { s } from "./styles";

export interface ContextDocsPickerProps {
  /** `agent` = Context tab (token footer); `skill` = drawer section (serialization). */
  variant: "agent" | "skill";
  /** The saved, ordered attachment. */
  saved: string[];
  onSave: (paths: string[]) => void;
  saving?: boolean;
}

export function ContextDocsPicker({ variant, saved, onSave, saving }: ContextDocsPickerProps) {
  const t = useTranslations("projectContext.picker");
  const { repoId, activeRepo } = useActiveRepo();
  const q = useContextDocs(repoId);
  const [draft, setDraft] = React.useState<string[]>(saved);
  const [filter, setFilter] = React.useState("");
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);

  // Reset the draft whenever the saved attachment changes (save, other agent).
  const savedKey = saved.join("\n");
  React.useEffect(() => setDraft(saved), [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const title = variant === "agent" ? t("agentTitle") : t("skillTitle");

  if (!repoId) return <EmptyState icon="Folder" title={t("noRepoTitle")} body={t("noRepoBody")} />;
  if (q.isLoading) {
    return (
      <div style={s.wrap}>
        <Skeleton height={24} width={220} />
        <Skeleton height={200} />
      </div>
    );
  }
  if (q.isError || !q.data) return <ErrorState body={t("loadError")} onRetry={() => void q.refetch()} />;

  const { docs, cloned, truncated, globs } = q.data;
  const rows = pickerRows(docs, draft);
  const visible = rows.filter((r) => matchesQuery(r.path, filter));
  const dirty = !sameList(draft, saved);
  const tokens = attachedTokens(docs, draft);
  const move = (from: number, to: number) => setDraft((cur) => moveItem(cur, from, to));

  const header = (
    <div style={s.header}>
      <h2 style={s.h2}>{title}</h2>
      <Badge color="var(--accent-text)" bg="var(--accent-bg)">
        {variant === "agent"
          ? t("attachedCount", { attached: draft.length, total: docs.length })
          : t("attachedOnly", { count: draft.length })}
      </Badge>
      <div style={s.filter}>
        <Icon.Search size={13} style={s.muted} />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t("filterPlaceholder")}
          aria-label={t("filterPlaceholder")}
          style={s.filterInput}
        />
      </div>
    </div>
  );

  const noDocs = rows.length === 0;

  return (
    <div style={s.wrap}>
      {header}
      <p style={s.hint}>{variant === "agent" ? t("agentHint") : t("skillHint")}</p>
      {activeRepo && <p style={s.source}>{t("sourceRepo", { repo: activeRepo.full_name })}</p>}

      {noDocs ? (
        !cloned ? (
          <EmptyState icon="Folder" title={t("notClonedTitle")} body={t("notClonedBody")} />
        ) : (
          <EmptyState icon="Folder" title={t("emptyTitle")} body={t("emptyBody", { globs: globs.join(", ") })} />
        )
      ) : (
        <ul style={s.list} data-testid="context-docs">
          {visible.length === 0 && <li style={s.muted}>{t("noMatches", { query: filter.trim() })}</li>}
          {visible.map((r) => {
            const name = r.doc?.name ?? r.path.split("/").pop() ?? r.path;
            const dir = r.doc?.dir ?? r.path.slice(0, r.path.length - name.length);
            return (
              <li
                key={r.path}
                draggable={r.attached}
                onDragStart={() => r.attached && setDragFrom(r.index)}
                onDragOver={(e) => r.attached && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (r.attached && dragFrom != null) move(dragFrom, r.index);
                  setDragFrom(null);
                }}
                onDragEnd={() => setDragFrom(null)}
                style={s.row(r.attached, r.attached && dragFrom === r.index)}
              >
                <button
                  type="button"
                  disabled={!r.attached}
                  aria-label={t("dragHandle", { path: r.path })}
                  onKeyDown={(e) => {
                    if (!r.attached) return;
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      move(r.index, r.index - 1);
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      move(r.index, r.index + 1);
                    }
                  }}
                  style={s.grip(r.attached)}
                >
                  <Icon.Menu size={14} />
                </button>
                <Checkbox
                  checked={r.attached}
                  onChange={() => setDraft((cur) => togglePath(cur, r.path))}
                  label={<span className="sr-only">{t("attach", { path: r.path })}</span>}
                />
                <div style={s.pathCell}>
                  <span className="mono" style={s.name}>
                    {name}
                  </span>
                  <span className="mono" style={s.dir}>
                    {dir}
                  </span>
                  {!r.doc && <span style={s.missing}>{t("missing")}</span>}
                </div>
                {r.doc && <DocTypeBadge type={r.doc.type} />}
                {r.doc && (
                  <Button
                    kind="ghost"
                    size="sm"
                    icon="Eye"
                    aria-label={t("previewLabel", { path: r.path })}
                    onClick={() => setPreview(r.path)}
                  >
                    {variant === "agent" ? t("preview") : undefined}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {truncated && <p style={s.notice}>{t("truncated", { count: docs.length })}</p>}

      {variant === "agent" ? (
        <div style={s.footer}>
          <span className="mono" style={s.tokens}>
            {t("tokens", { tokens: tokens.toLocaleString("en-US") })}
          </span>
          <span style={s.footerNote}>{t("agentFooter")}</span>
        </div>
      ) : (
        draft.length > 0 && (
          <>
            <div style={s.serializedLabel}>{t("serializesAs")}</div>
            <pre className="mono" style={s.serialized} data-testid="context-serialized">
              {serializeAttachments(draft)}
            </pre>
            <div style={s.footer}>
              <span className="mono" style={s.tokens}>
                {t("tokens", { tokens: tokens.toLocaleString("en-US") })}
              </span>
              <span style={s.footerNote}>{t("skillFooter")}</span>
            </div>
          </>
        )
      )}

      <div style={s.actions}>
        <Button kind="primary" icon="Check" onClick={() => onSave(draft)} disabled={!dirty || saving}>
          {saving ? t("saving") : t("save")}
        </Button>
        {dirty && <span style={s.muted}>{t("unsaved")}</span>}
      </div>

      {preview && repoId && <DocPreviewModal repoId={repoId} path={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
