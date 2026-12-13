"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { OnboardingTour } from "@devdigest/shared";
import { ShareLinkButton } from "../ShareLinkButton";
import { agoParts, fmtInt } from "./helpers";

export function TourHeader({
  repoName,
  tour,
  generating,
  onRegenerate,
}: {
  repoName: string;
  tour: OnboardingTour | null;
  generating: boolean;
  onRegenerate: () => void;
}) {
  const t = useTranslations("onboarding");
  const ago = tour ? agoParts(tour.generated_at) : null;
  const usage = tour?.usage ?? null;
  const tokens = usage ? fmtInt(usage.tokens_in + usage.tokens_out) : "";

  return (
    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 18 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", margin: 0 }}>
          {t("header.title", { repo: repoName })}
        </h1>
        {tour && ago && (
          <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4, lineHeight: 1.45 }}>
            {t("header.generatedFrom", {
              files: fmtInt(tour.built_from.files_indexed),
              ago: ago.key === "now" ? t("ago.now") : t(`ago.${ago.key}`, { n: ago.n }),
            })}
          </p>
        )}
        {usage && (
          <p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
            {usage.cost_usd == null
              ? t("header.usageNoCost", { tokens })
              : t("header.usage", { tokens, cost: usage.cost_usd.toFixed(2) })}
          </p>
        )}
      </div>
      {tour && (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Button
            kind="secondary"
            size="sm"
            icon="RefreshCw"
            loading={generating}
            disabled={generating}
            onClick={onRegenerate}
          >
            {generating ? t("regenerating") : t("regenerate")}
          </Button>
          <ShareLinkButton />
        </div>
      )}
    </div>
  );
}
