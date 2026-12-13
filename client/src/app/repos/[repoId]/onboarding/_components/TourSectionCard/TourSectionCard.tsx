"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";
import type { OnboardingReason } from "@devdigest/shared";
import { s } from "./styles";

export type TourSectionKind =
  | "architecture_overview"
  | "critical_paths"
  | "how_to_run"
  | "guided_reading"
  | "first_tasks";

export const SECTION_ICON: Record<TourSectionKind, IconName> = {
  architecture_overview: "Boxes",
  critical_paths: "Activity",
  how_to_run: "Command",
  guided_reading: "ListChecks",
  first_tasks: "Target",
};

export function TourSectionCard({
  kind,
  title,
  children,
}: {
  kind: TourSectionKind;
  title: string;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(true);
  const I = Icon[SECTION_ICON[kind]];
  const bodyId = `tour-body-${kind}`;
  return (
    <section id={kind} style={s.card}>
      <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)} style={s.header}>
        <span style={s.iconBox}>
          <I size={15} />
        </span>
        <h3 style={s.title}>{title}</h3>
        <Icon.ChevronDown size={16} style={s.chevron(open)} />
      </button>
      {open && (
        <div id={bodyId} style={s.body}>
          {children}
        </div>
      )}
    </section>
  );
}

/** First model-related reason (llm_*), translated; falls back to "Unknown error". */
export function useModelReason(reasons: readonly OnboardingReason[]): string {
  const t = useTranslations("onboarding");
  const r = reasons.find((x) => x === "llm_unconfigured" || x === "llm_failed" || x === "llm_invalid");
  return r ? t(`reasonShort.${r}`) : t("unknownError");
}

/** Placeholder shown where a section needs the model but it did not run. */
export function NeedsModelNote({ reasons }: { reasons: readonly OnboardingReason[] }) {
  const t = useTranslations("onboarding");
  const reason = useModelReason(reasons);
  const r = reasons.find((x) => x === "llm_unconfigured" || x === "llm_failed" || x === "llm_invalid");
  // The next step depends on the reason: only "unconfigured" asks to configure a provider.
  const action = t(`needsModelAction.${r ?? "unknown"}`);
  return <p style={s.note}>{t("placeholder.needsModel", { reason, action })}</p>;
}
