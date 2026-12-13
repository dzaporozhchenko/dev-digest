"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { OnboardingReason, TourFirstTasksSection } from "@devdigest/shared";
import { TourSectionCard, NeedsModelNote } from "../TourSectionCard";

export function FirstTasksSection({
  section,
  reasons,
}: {
  section: TourFirstTasksSection;
  reasons: readonly OnboardingReason[];
}) {
  const t = useTranslations("onboarding");
  return (
    <TourSectionCard kind={section.kind} title={t("sectionTitle.first_tasks")}>
      {section.tasks.length === 0 ? (
        <NeedsModelNote reasons={reasons} />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 4 }}>
          {section.tasks.map((task, i) => (
            <div key={`${i}-${task.title}`} style={{ padding: 12, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-surface)" }}>
              <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35 }}>{task.title}</div>
              {task.scope && (
                <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)", margin: "7px 0" }}>
                  {task.scope}
                </div>
              )}
              <Badge
                color={task.complexity === "low" ? "var(--ok)" : "var(--warn)"}
                bg="transparent"
                style={{ border: "1px solid var(--border-strong)" }}
              >
                {t(`complexity.${task.complexity}`)}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </TourSectionCard>
  );
}
