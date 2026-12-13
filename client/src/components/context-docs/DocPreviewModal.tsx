/* DocPreviewModal — read-only preview of one project document (rendered markdown). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Markdown, Modal, Skeleton } from "@devdigest/ui";
import { useContextDocContent } from "@/lib/hooks/project-context";
import { DocTypeBadge } from "./DocTypeBadge";
import { s } from "./styles";

export function DocPreviewModal({
  repoId,
  path,
  onClose,
}: {
  repoId: string;
  path: string;
  onClose: () => void;
}) {
  const t = useTranslations("projectContext.previewModal");
  const q = useContextDocContent(repoId, path);
  return (
    <Modal width={760} title={<span className="mono">{path}</span>} onClose={onClose}>
      {q.isLoading ? (
        <Skeleton height={220} />
      ) : q.isError || !q.data ? (
        <ErrorState body={t("loadError")} onRetry={() => void q.refetch()} />
      ) : (
        <div style={s.previewWrap}>
          <div style={s.previewMeta}>
            <DocTypeBadge type={q.data.type} />
            <span>
              {t("meta", {
                type: q.data.type,
                tokens: q.data.tokens.toLocaleString("en-US"),
                kb: (q.data.size / 1024).toFixed(1),
              })}
            </span>
          </div>
          <div style={s.previewBody}>
            <Markdown>{q.data.content}</Markdown>
          </div>
        </div>
      )}
    </Modal>
  );
}
