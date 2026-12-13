"use client";

import { useTranslations } from "next-intl";
import type { OnboardingReason, TourArchitectureSection } from "@devdigest/shared";
import { TourSectionCard, NeedsModelNote } from "../TourSectionCard";
import { TourMarkdown } from "../TourMarkdown";
import { ModuleDiagram } from "../ModuleDiagram";

export function ArchitectureSection({
  section,
  reasons,
}: {
  section: TourArchitectureSection;
  reasons: readonly OnboardingReason[];
}) {
  const t = useTranslations("onboarding");
  return (
    <TourSectionCard kind={section.kind} title={t("sectionTitle.architecture_overview")}>
      {section.body_md ? <TourMarkdown>{section.body_md}</TourMarkdown> : <NeedsModelNote reasons={reasons} />}
      <div style={{ marginTop: 12 }}>
        <ModuleDiagram diagram={section.diagram} />
      </div>
    </TourSectionCard>
  );
}
