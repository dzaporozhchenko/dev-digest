/* PriorPrsAccordion — earlier merged PRs that touched the same files (from GitHub).
   Collapsed by default; failures arrive as an empty list from the server. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Avatar, Badge, Icon, MonoLink } from "@devdigest/ui";
import type { PrHistoryItem } from "@devdigest/shared";
import { usePrHistory } from "@/lib/hooks";
import { githubPrUrl } from "@/lib/github-urls";
import { s } from "./styles";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 10);
}

function HistoryRow({ item, last, repoFullName }: { item: PrHistoryItem; last: boolean; repoFullName?: string }) {
  const t = useTranslations("blast");
  const num = `#${item.pr_number}`;
  return (
    <div style={s.row(last)}>
      <div style={s.rail}>
        <span style={s.dot} />
        {!last && <span style={s.line} />}
      </div>
      <div style={s.main}>
        <div style={s.titleRow}>
          {repoFullName ? (
            <MonoLink href={githubPrUrl(repoFullName, item.pr_number)}>{num}</MonoLink>
          ) : (
            <span className="mono" style={s.prNum}>
              {num}
            </span>
          )}
          <span style={s.prTitle}>{item.title}</span>
        </div>
        <div style={s.meta}>
          <Avatar name={item.author || "?"} size={15} />
          {item.author}
          <span>·</span>
          {formatDate(item.merged_at)}
          {item.files_overlap.length > 0 && (
            <>
              <span>·</span>
              <span title={item.files_overlap.join("\n")}>
                {t("history.overlap", { count: item.files_overlap.length })}
              </span>
            </>
          )}
        </div>
        {item.notes && <div style={s.notes}>{item.notes}</div>}
      </div>
    </div>
  );
}

export function PriorPrsAccordion({
  prId,
  headSha,
  repoFullName,
}: {
  prId: string | null;
  headSha?: string | null;
  repoFullName?: string;
}) {
  const t = useTranslations("blast");
  const { data, isLoading } = usePrHistory(prId, headSha);
  const [open, setOpen] = React.useState(false);

  if (!prId || isLoading) return null;
  const history = data?.history ?? [];

  return (
    <div style={s.box}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={s.header(open)}>
        <Icon.History size={14} style={{ color: "var(--text-muted)" }} />
        <span style={s.title}>{t("history.title")}</span>
        <Badge color="var(--text-secondary)">{history.length}</Badge>
        <Icon.ChevronDown size={15} style={s.chevron(open)} />
      </button>
      {open && (
        <div style={s.body}>
          {history.length === 0 ? (
            <div style={s.empty}>{t("history.empty")}</div>
          ) : (
            history.map((h, i) => (
              <HistoryRow
                key={h.pr_number}
                item={h}
                last={i === history.length - 1}
                repoFullName={repoFullName}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}
