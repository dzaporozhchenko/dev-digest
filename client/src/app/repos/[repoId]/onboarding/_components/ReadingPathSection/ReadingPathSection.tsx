"use client";

import { useTranslations } from "next-intl";
import type { TourGuidedReadingSection } from "@devdigest/shared";
import { TourSectionCard, OpenLink, tourStyles as s } from "../TourSectionCard";
import type { TourRepoRef } from "../TourSectionCard";

export function ReadingPathSection({ section, repo }: { section: TourGuidedReadingSection; repo: TourRepoRef }) {
  const t = useTranslations("onboarding");
  return (
    <TourSectionCard kind={section.kind} title={t("sectionTitle.guided_reading")}>
      {section.items.length === 0 || section.basis === "none" ? (
        <p style={s.note}>{t("placeholder.noReadingPath")}</p>
      ) : (
        <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
          {section.items.map((r, i) => (
            <li key={r.path} style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
              <span
                className="tnum"
                style={{ width: 20, height: 20, borderRadius: 99, background: "var(--accent-bg)", color: "var(--accent)", fontSize: 11, fontWeight: 700, display: "grid", placeItems: "center", flexShrink: 0, marginTop: 1 }}
              >
                {i + 1}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span className="mono" style={s.mono}>
                  {r.path}
                </span>
                <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2 }}>{r.why}</div>
              </div>
              <OpenLink repo={repo} path={r.path} />
            </li>
          ))}
        </ol>
      )}
    </TourSectionCard>
  );
}
