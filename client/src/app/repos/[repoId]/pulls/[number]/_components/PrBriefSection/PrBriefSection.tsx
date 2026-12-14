/* PrBriefSection — PR Brief on Overview. DOM order: verdict → summary → grid
   (Intent + Risk areas | Blast) → Review focus. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Card, EmptyState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrFile, ReviewRecord, Verdict } from "@devdigest/shared";
import { useGeneratePrBrief, usePrBrief } from "@/lib/hooks/brief";
import { IntentCard } from "../IntentCard";
import { BlastRadiusCard } from "../BlastRadiusCard";
import { VerdictBanner } from "../VerdictBanner";
import { RiskPillRow } from "../RiskPillRow";
import { ReviewFocusList } from "../ReviewFocusList";
import { InlineCodeText } from "../InlineCodeText";
import { SETTINGS_HREF, SETTINGS_REASONS } from "./constants";
import { s } from "./styles";

interface Props {
  prId: string | null;
  headSha: string | null | undefined;
  files: readonly PrFile[];
  reviews: readonly ReviewRecord[];
  onOpenInDiff: (file: string, line: number | null) => void;
}

export function PrBriefSection({ prId, headSha, files, reviews, onOpenInDiff }: Props) {
  const t = useTranslations("brief");
  const { data, timedOut } = usePrBrief(prId, headSha);
  const generate = useGeneratePrBrief(prId);
  const diffPaths = React.useMemo(() => files.map((f) => f.path), [files]);

  const brief = data?.brief ?? null;
  const generating = data?.state === "generating" || generate.isPending;
  const failed = data?.last_attempt ?? null;
  const review = reviews.find((r) => r.kind === "review" && r.verdict) ?? null;

  const action = (
    <Button size="sm" disabled={generating || !prId} onClick={() => generate.mutate()}>
      {generating ? t("generating") : brief ? t("regenerate") : t("generate")}
    </Button>
  );

  return (
    <section style={s.wrap}>
      <div style={s.head}>
        <SectionLabel icon="Sparkles">{t("section.title")}</SectionLabel>
        {action}
      </div>

      <div aria-live="polite" style={s.note}>
        {generating && <span>{timedOut ? t("timedOut") : t("generating")}</span>}
        {data?.stale && !generating && <span>{t("stale")}</span>}
      </div>

      {failed && !generating && (
        <div role="alert" style={s.warn}>
          <div>
            {brief
              ? t("failed.withBrief", { date: new Date(brief.generated_at).toLocaleString() })
              : t("failed.noBrief")}
          </div>
          <div style={s.note}>
            {t(`reason.${failed.reason}`)}
            {SETTINGS_REASONS.includes(failed.reason) ? (
              <Link href={SETTINGS_HREF}>{t("settingsLink")}</Link>
            ) : (
              <Button size="sm" onClick={() => generate.mutate()}>
                {t("retry")}
              </Button>
            )}
          </div>
        </div>
      )}

      {!brief && generating && <Skeleton height={120} />}
      {!brief && !generating && !failed && data && <EmptyState title={t("empty.body")} />}

      {brief &&
        (review?.verdict ? (
          // Design: the brief summary sits in the banner's summary slot (one summary, not two).
          <VerdictBanner
            verdict={review.verdict as Verdict}
            summary={<InlineCodeText text={brief.summary} />}
              score={review.score}
              findingsCount={review.findings.length}
              blockers={review.findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length}
            agentName={review.agent_name}
          />
        ) : (
          <Card>
            <p style={s.summary}>
              <InlineCodeText text={brief.summary} />
            </p>
          </Card>
        ))}

      <div style={s.grid}>
        <div style={s.col}>
          <Card style={s.card}>
            <IntentCard prId={prId} />
            {brief && <div style={s.divider} />}
            {brief && (
              <div>
                <SectionLabel icon="AlertTriangle">{t("riskAreas")}</SectionLabel>
                <RiskPillRow risks={brief.risks} diffPaths={diffPaths} onOpen={onOpenInDiff} />
              </div>
            )}
          </Card>
        </div>
        <div style={s.col}>
          <BlastRadiusCard prId={prId} headSha={headSha ?? null} />
        </div>
      </div>

      {brief && brief.review_focus.length > 0 && (
        <Card>
          <SectionLabel icon="Target">{t("reviewFocus")}</SectionLabel>
          <ReviewFocusList items={brief.review_focus} diffPaths={diffPaths} onOpen={onOpenInDiff} />
        </Card>
      )}
    </section>
  );
}
