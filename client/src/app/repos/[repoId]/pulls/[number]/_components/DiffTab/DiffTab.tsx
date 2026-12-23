"use client";

import React from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import { type DiffCommentApi, type DiffFindingsApi, type DiffTarget } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { FindingCard } from "../FindingCard";
import { SmartDiffView, latestFindings } from "../SmartDiffView";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  /** PR-level line totals for the "N files · +A −D" summary. */
  additions: number;
  deletions: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  headSha?: string | null;
  repoFullName?: string | null;
}

export function DiffTab({ prId, filesCount, additions, deletions, files, canComment, headSha, repoFullName }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  const { data: reviews } = usePrReviews(prId);
  const { data: smartDiff } = useSmartDiff(prId, headSha);
  const action = useFindingAction();
  const params = useSearchParams();
  const targetFile = params.get("file");
  const targetLineRaw = params.get("line");
  const target = React.useMemo<DiffTarget | null>(() => {
    if (!targetFile) return null;
    const n = Number.parseInt(targetLineRaw ?? "", 10);
    return { file: targetFile, line: n > 0 ? n : null };
  }, [targetFile, targetLineRaw]);
  const targetMissing = !!target && !files.some((f) => f.path === target.file);
  // One switch for GitHub comments and review findings; starts shown so findings are
  // visible without a click.
  const [showComments, setShowComments] = React.useState(true);

  const commentCount = comments?.length ?? 0;
  const findings = React.useMemo(() => latestFindings(reviews), [reviews]);
  const agentReviewIds = React.useMemo(
    () => new Set((reviews ?? []).filter((r) => r.agent_id).map((r) => r.id)),
    [reviews],
  );
  const reviewCount = React.useMemo(() => (reviews ?? []).filter((r) => r.kind === "review").length, [reviews]);
  const toggleCount = commentCount + findings.length;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const findingsApi: DiffFindingsApi = {
    findings,
    show: showComments,
    renderFinding: (f) => (
      <FindingCard
        f={f}
        defaultExpanded
        pending={action.isPending}
        repoFullName={repoFullName}
        headSha={headSha}
        evalEligible={agentReviewIds.has(f.review_id)}
        onAction={(act) => action.mutate({ findingId: f.id, action: act, prId: prId ?? undefined })}
      />
    ),
    labels: {
      severity: {
        CRITICAL: t("smartDiff.sevBlocker"),
        WARNING: t("smartDiff.sevWarning"),
        SUGGESTION: t("smartDiff.sevSuggestion"),
      },
      fileDot: t("smartDiff.fileHasFindings"),
      unanchored: (count) => t("smartDiff.unanchoredTitle", { count }),
    },
  };

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          toggleCount > 0 ? (
            <Button
              kind="ghost"
              size="sm"
              icon={showComments ? "EyeOff" : "Eye"}
              onClick={() => setShowComments((v) => !v)}
            >
              {t(showComments ? "smartDiff.hideComments" : "smartDiff.showComments", { count: toggleCount })}
            </Button>
          ) : undefined
        }
      >
        {t("smartDiff.sectionTitle")}
      </SectionLabel>
      {targetMissing && (
        <div role="status" style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 8 }}>
          {t("smartDiff.fileNotInDiff")}
        </div>
      )}
      <SmartDiffView
        files={files}
        smartDiff={smartDiff}
        findings={findingsApi}
        commenting={commenting}
        reviewCount={reviewCount}
        totals={{ files: filesCount, additions, deletions }}
        target={targetMissing ? null : target}
      />
    </section>
  );
}
