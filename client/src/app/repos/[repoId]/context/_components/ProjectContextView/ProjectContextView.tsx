/* ProjectContextView — /repos/:repoId/context (design N6). Lists the markdown
   documents the reader finds in the repo checkout (specs/, docs/, insights/ by
   default — PROJECT_CONTEXT_GLOBS), previews one, and shows which agents and
   skills attach it. Read-only: the docs live in the repo, and attaching happens
   in the agent's Context tab / the skill's "Project context to use" section.
   Selected doc lives in ?doc=. */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Icon, Markdown, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { DocTypeBadge } from "@/components/context-docs";
import { useAgents, useContextDocContent, useContextDocs, useSkills } from "@/lib/hooks";
import { useRepoNotFound } from "@/lib/repo-context";
import { groupByType, usageOf } from "./helpers";
import { s } from "./styles";

export function ProjectContextView() {
  const t = useTranslations("projectContext.page");
  const tType = useTranslations("projectContext.type");
  const { repoId } = useParams<{ repoId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const repoNotFound = useRepoNotFound(repoId);
  const list = useContextDocs(repoId);
  const agents = useAgents();
  const skills = useSkills();

  const crumb = [{ label: t("crumb") }];
  const docs = list.data?.docs ?? [];
  const selected = search.get("doc") ?? docs[0]?.path ?? null;
  const content = useContextDocContent(repoId, selected);

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }
  if (list.isLoading) {
    return (
      <AppShell crumb={crumb}>
        <div style={{ padding: 28 }}>
          <Skeleton height={320} />
        </div>
      </AppShell>
    );
  }
  if (list.isError || !list.data) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState title={t("loadError")} onRetry={() => void list.refetch()} />
      </AppShell>
    );
  }
  if (docs.length === 0) {
    return (
      <AppShell crumb={crumb}>
        {list.data.cloned ? (
          <EmptyState icon="Folder" title={t("emptyTitle")} body={t("emptyBody")} />
        ) : (
          <EmptyState icon="Folder" title={t("notClonedTitle")} body={t("notClonedBody")} />
        )}
      </AppShell>
    );
  }

  const select = (path: string) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("doc", path);
    router.replace(`/repos/${repoId}/context?${sp.toString()}`);
  };
  const doc = docs.find((d) => d.path === selected) ?? null;
  const usage = selected ? usageOf(selected, agents.data ?? [], skills.data ?? []) : null;
  const usedCount = usage ? usage.agents.length + usage.skills.length : 0;

  return (
    <AppShell crumb={crumb}>
      <div style={s.shell}>
        <aside style={s.side} aria-label={t("heading")}>
          <div style={s.sideHead}>
            <div style={s.sideTitle}>{t("heading")}</div>
            <div className="mono" style={s.globs} title={t("globs")}>
              {list.data.globs.join(", ")}
            </div>
          </div>
          <nav style={s.sideList} data-testid="context-doc-list">
            {groupByType(docs).map((g) => (
              <div key={g.type}>
                <div style={s.group}>{tType(g.type)}</div>
                {g.docs.map((d) => {
                  const active = d.path === selected;
                  return (
                    <button
                      key={d.path}
                      type="button"
                      onClick={() => select(d.path)}
                      aria-current={active ? "page" : undefined}
                      title={d.path}
                      style={s.item(active)}
                    >
                      <Icon.FileText size={13} style={s.itemIcon(active)} />
                      <span className="mono" style={s.itemText}>
                        {d.path}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div style={s.sideFoot}>
            <span style={s.dot} />
            {t("docCount", { count: docs.length })}
          </div>
        </aside>

        <section style={s.main}>
          {doc ? (
            <>
              <div style={s.mainHead}>
                <span className="mono" style={s.docTitle}>
                  {doc.path}
                </span>
                <DocTypeBadge type={doc.type} />
                <span
                  style={s.usedBy}
                  title={usage ? [...usage.agents, ...usage.skills.map((n) => `skill: ${n}`)].join("\n") : undefined}
                >
                  <Icon.Cpu size={13} />
                  {usedCount > 0
                    ? t("usedBy", { agents: usage!.agents.length, skills: usage!.skills.length })
                    : t("notUsed")}
                </span>
              </div>
              <div style={s.body}>
                <div style={s.bodyInner}>
                  {content.isLoading ? (
                    <Skeleton height={240} />
                  ) : content.isError || !content.data ? (
                    <ErrorState title={t("loadError")} onRetry={() => void content.refetch()} />
                  ) : (
                    <Markdown>{content.data.content}</Markdown>
                  )}
                  {usedCount === 0 && <p style={s.hint}>{t("attachHint")}</p>}
                </div>
              </div>
            </>
          ) : (
            <div style={s.center}>{t("selectDoc")}</div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
