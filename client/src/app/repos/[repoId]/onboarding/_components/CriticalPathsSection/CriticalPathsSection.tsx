"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { OnboardingReason, TourCriticalPathsSection } from "@devdigest/shared";
import { TourSectionCard, NeedsModelNote, OpenLink, tourStyles as s } from "../TourSectionCard";
import type { TourRepoRef } from "../TourSectionCard";

export function CriticalPathsSection({
  section,
  reasons,
  repo,
}: {
  section: TourCriticalPathsSection;
  reasons: readonly OnboardingReason[];
  repo: TourRepoRef;
}) {
  const t = useTranslations("onboarding");
  return (
    <TourSectionCard kind={section.kind} title={t("sectionTitle.critical_paths")}>
      {section.files.length === 0 ? (
        <NeedsModelNote reasons={reasons} />
      ) : (
        <div style={s.list}>
          {section.files.map((f) => (
            <div
              key={f.path}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 11px", borderRadius: 7, background: "var(--bg-surface)" }}
            >
              <Icon.FileText size={13} style={{ color: "var(--text-muted)" }} />
              <span className="mono" style={s.mono}>
                {f.path}
              </span>
              <span style={{ fontSize: 12, color: "var(--text-secondary)", flex: 1 }}>{`— ${f.description}`}</span>
              <OpenLink repo={repo} path={f.path} />
            </div>
          ))}
        </div>
      )}
    </TourSectionCard>
  );
}
