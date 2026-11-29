/* ConventionsView — /repos/:repoId/conventions. Run an extraction, review each
   evidence-backed candidate (accept / reject / edit), then turn the accepted
   ones into a skill. Ported from ScreenConventions in screen_conv_conf.jsx;
   scanning / failed / none-found states and the skill modal are additions. */
"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { ConventionStatus } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import {
  isRunInFlight,
  useConventions,
  useExtractConventions,
  useUpdateConvention,
} from "@/lib/hooks";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ApiError } from "@/lib/api";
import { ConventionCard } from "../ConventionCard";
import { ConventionSkillModal } from "../ConventionSkillModal";
import { SKELETON_CARDS } from "./constants";
import { groupByStatus, viewState } from "./helpers";
import { s } from "./styles";

const GROUP_ORDER: ConventionStatus[] = ["pending", "accepted", "rejected"];

export function ConventionsView() {
  const t = useTranslations("conventions.page");
  const format = useFormatter();
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const list = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const update = useUpdateConvention(repoId);
  const [modalOpen, setModalOpen] = React.useState(false);

  const repoName = activeRepo?.name ?? t("repoFallback");
  const crumb = [{ label: t("crumbLab") }, { label: t("crumbConventions") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const data = list.data;
  const run = data?.last_run ?? null;
  const scanning = extract.isPending || isRunInFlight(data);
  const candidates = data?.candidates ?? [];
  const groups = groupByStatus(candidates);
  const pendingId = update.isPending ? update.variables?.id : undefined;
  const runExtraction = () => extract.mutate();

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.title}>
              {t("headingPrefix")}
              <span className="mono" style={s.repo}>
                {repoName}
              </span>
            </h1>
            <p style={s.subtitle}>
              {candidates.length > 0 ? t("candidateCount", { count: candidates.length }) : t("subtitle")}
            </p>
            {run?.finished_at && run.samples != null && (
              <p style={s.meta}>
                {t("lastRun", { when: format.relativeTime(new Date(run.finished_at)), samples: run.samples })}
              </p>
            )}
          </div>
          {data && (data.last_run || candidates.length > 0) && (
            <Button kind="secondary" size="sm" icon="RefreshCw" loading={scanning} disabled={scanning} onClick={runExtraction}>
              {scanning ? t("scanning") : t("rescan")}
            </Button>
          )}
        </div>

        {run?.status === "failed" && !scanning && (
          <div role="alert" style={s.banner("error")}>
            <Icon.AlertOctagon size={15} style={s.bannerIcon} />
            <div>
              <div style={s.bannerTitle}>{t("extractionFailed")}</div>
              <div>{t("extractionFailedBody", { message: run.error ?? "" })}</div>
            </div>
          </div>
        )}

        {list.isLoading ? (
          <div style={s.skeletons}>
            {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
              <Skeleton key={i} height={150} />
            ))}
          </div>
        ) : list.isError || !data ? (
          <ErrorState
            title={t("loadError")}
            body={list.error instanceof ApiError ? list.error.message : undefined}
            onRetry={() => list.refetch()}
          />
        ) : (
          (() => {
            switch (viewState(data, extract.isPending)) {
              case "never-run":
                return (
                  <EmptyState
                    icon="ListChecks"
                    title={t("empty.title")}
                    body={t("empty.body")}
                    cta={t("empty.cta")}
                    onCta={runExtraction}
                    ctaLoading={extract.isPending}
                  />
                );
              case "scanning":
                return (
                  <>
                    <div role="status" style={s.banner("info")}>
                      <Icon.RefreshCw size={15} style={s.bannerIcon} />
                      <div>
                        <div style={s.bannerTitle}>{t("scanning")}</div>
                        <div>{t("scanningBody")}</div>
                      </div>
                    </div>
                    <div style={s.skeletons}>
                      {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
                        <Skeleton key={i} height={150} />
                      ))}
                    </div>
                  </>
                );
              case "none-found":
                return <EmptyState icon="ListChecks" title={t("noneFound.title")} body={t("noneFound.body")} />;
              case "list":
                return (
                  <>
                    <div style={s.bulk}>
                      <div style={s.bulkLeft}>
                        {groups.pending.length > 0 && (
                          <>
                            <Button
                              kind="ghost"
                              size="sm"
                              icon="Check"
                              onClick={() =>
                                groups.pending.forEach((c) => update.mutate({ id: c.id, patch: { status: "accepted" } }))
                              }
                            >
                              {t("acceptAll", { count: groups.pending.length })}
                            </Button>
                            <Button
                              kind="ghost"
                              size="sm"
                              icon="X"
                              onClick={() =>
                                groups.pending.forEach((c) => update.mutate({ id: c.id, patch: { status: "rejected" } }))
                              }
                            >
                              {t("rejectAll")}
                            </Button>
                          </>
                        )}
                      </div>
                      <span title={groups.accepted.length === 0 ? t("createSkillHint") : undefined}>
                        <Button
                          kind="primary"
                          size="sm"
                          icon="Sparkles"
                          disabled={groups.accepted.length === 0}
                          onClick={() => setModalOpen(true)}
                        >
                          {t("createSkill", { count: groups.accepted.length })}
                        </Button>
                      </span>
                    </div>

                    {GROUP_ORDER.filter((g) => groups[g].length > 0).map((g) => (
                      <section key={g} style={s.group} aria-label={t(`groups.${g}`)}>
                        <div style={s.groupLabel}>
                          {t(`groups.${g}`)} · {groups[g].length}
                        </div>
                        {groups[g].map((c) => (
                          <ConventionCard
                            key={c.id}
                            convention={c}
                            repoFullName={activeRepo?.full_name ?? ""}
                            branch={activeRepo?.default_branch ?? "main"}
                            pending={pendingId === c.id}
                            onPatch={(patch) => update.mutate({ id: c.id, patch })}
                          />
                        ))}
                      </section>
                    ))}
                  </>
                );
            }
          })()
        )}
      </div>

      {modalOpen && (
        <ConventionSkillModal
          repoId={repoId}
          repoName={repoName}
          repoFullName={activeRepo?.full_name ?? repoName}
          accepted={groups.accepted}
          onClose={() => setModalOpen(false)}
          onSaved={() => setModalOpen(false)}
        />
      )}
    </AppShell>
  );
}
