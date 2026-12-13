/* OnboardingTourView — /repos/:repoId/onboarding. Generate a five-section repo tour,
   poll while generating, and show honest status (index reasons, stale, last attempt).
   Ported from screen_tour.jsx; failed / generating / timed-out states are additions. */
"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { OnboardingTour } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useGenerateOnboardingTour, useOnboardingTour, useResyncRepoIntel } from "@/lib/hooks";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { ArchitectureSection } from "../ArchitectureSection";
import { CriticalPathsSection } from "../CriticalPathsSection";
import { HowToRunSection } from "../HowToRunSection";
import { ReadingPathSection } from "../ReadingPathSection";
import { FirstTasksSection } from "../FirstTasksSection";
import { TourHeader } from "../TourHeader";
import { TourStatusBanner } from "../TourStatusBanner";
import { TourToc } from "../TourToc";

function Sections({ tour, repo }: { tour: OnboardingTour; repo: { fullName: string; defaultBranch: string } }) {
  const reasons = tour.reasons;
  return (
    <>
      {tour.sections.map((sec) => {
        switch (sec.kind) {
          case "architecture_overview":
            return <ArchitectureSection key={sec.kind} section={sec} reasons={reasons} />;
          case "critical_paths":
            return <CriticalPathsSection key={sec.kind} section={sec} reasons={reasons} repo={repo} />;
          case "how_to_run":
            return <HowToRunSection key={sec.kind} section={sec} />;
          case "guided_reading":
            return <ReadingPathSection key={sec.kind} section={sec} repo={repo} />;
          case "first_tasks":
            return <FirstTasksSection key={sec.kind} section={sec} reasons={reasons} />;
        }
      })}
    </>
  );
}

export function OnboardingTourView() {
  const t = useTranslations("onboarding");
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const toast = useToast();
  const query = useOnboardingTour(repoId);
  const generate = useGenerateOnboardingTour(repoId);
  const resync = useResyncRepoIntel(repoId);

  const crumb = [{ label: t("title") }];
  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const data = query.data;
  const tour = data?.tour ?? null;
  const generating = generate.isPending || data?.state === "generating";
  const timedOut = query.timedOut && data?.state === "generating";
  const repo = { fullName: activeRepo?.full_name ?? "", defaultBranch: activeRepo?.default_branch ?? "main" };
  const runGenerate = () => generate.mutate();
  const runResync = () => resync.mutate(undefined, { onSuccess: () => toast.success(t("resync.started")) });

  return (
    <AppShell crumb={crumb}>
      <div style={{ padding: "20px 28px 40px", maxWidth: 1080, margin: "0 auto" }}>
        <TourHeader
          repoName={activeRepo?.name ?? ""}
          tour={tour}
          generating={generating}
          onRegenerate={runGenerate}
        />

        {query.isError && (
          <ErrorState
            title={t("loadError.title")}
            body={query.error instanceof ApiError ? query.error.message : undefined}
            onRetry={() => query.refetch()}
          />
        )}

        {query.isLoading ? (
          <Skeleton height={220} />
        ) : !data ? null : (
          <>
            <TourStatusBanner
              tour={tour}
              stale={data.stale}
              lastAttempt={data.last_attempt}
              generating={generating}
              resyncing={resync.isPending}
              onRegenerate={runGenerate}
              onResync={runResync}
            />

            {generating && (
              <div
                role="status"
                aria-live="polite"
                style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, fontSize: 13, color: "var(--text-secondary)" }}
              >
                <Icon.RefreshCw size={15} />
                <span>{timedOut ? t("polling.tooLong") : t("polling.generating")}</span>
                {timedOut && (
                  <Button kind="secondary" size="sm" onClick={runGenerate}>
                    {t("polling.retry")}
                  </Button>
                )}
              </div>
            )}

            {tour ? (
              <div style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Sections tour={tour} repo={repo} />
                </div>
                <TourToc items={tour.sections.map((sec) => ({ kind: sec.kind, title: t(`sectionTitle.${sec.kind}`) }))} />
              </div>
            ) : generating ? (
              <Skeleton height={220} />
            ) : (
              <EmptyState
                icon="Boxes"
                title={t("generate.title")}
                body={`${t("generate.body")} ${t("generate.estimate")}`}
                cta={t("generate.cta")}
                onCta={runGenerate}
                ctaLoading={generate.isPending}
              />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
