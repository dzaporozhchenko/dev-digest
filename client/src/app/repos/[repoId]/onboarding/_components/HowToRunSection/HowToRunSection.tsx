"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { TourHowToRunSection } from "@devdigest/shared";
import { TourSectionCard, tourStyles as s } from "../TourSectionCard";
import { TourMarkdown } from "../TourMarkdown";

const COPIED_MS = 1500;

export function HowToRunSection({ section }: { section: TourHowToRunSection }) {
  const t = useTranslations("onboarding");
  const [copied, setCopied] = React.useState<number | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const copy = async (command: string, i: number) => {
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      return;
    }
    setCopied(i);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), COPIED_MS);
  };

  return (
    <TourSectionCard kind={section.kind} title={t("sectionTitle.how_to_run")}>
      <TourMarkdown>{section.intro_md}</TourMarkdown>
      {section.steps.length === 0 ? (
        <p style={s.note}>{t("placeholder.noRunSteps")}</p>
      ) : (
        <div style={s.list}>
          {section.steps.map((st, i) => (
            <div key={`${i}-${st.command}`}>
              <div
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 7, background: "var(--code-bg)", border: "1px solid var(--border)" }}
              >
                <span className="tnum" style={{ fontSize: 11, color: "var(--text-muted)", width: 14 }}>
                  {i + 1}
                </span>
                <code className="mono" style={{ fontSize: 12, color: "var(--text-primary)", flex: 1, overflowWrap: "anywhere" }}>
                  {st.command}
                </code>
                <button
                  type="button"
                  aria-label={`${t("copy.button")} ${i + 1}`}
                  onClick={() => void copy(st.command, i)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "transparent", border: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: 11.5 }}
                >
                  {copied === i ? <Icon.Check size={13} /> : <Icon.Copy size={13} />}
                  {copied === i && <span role="status">{t("copy.copied")}</span>}
                </button>
              </div>
              {st.note && <div style={{ fontSize: 12, color: "var(--text-muted)", margin: "3px 0 0 36px" }}>{st.note}</div>}
            </div>
          ))}
        </div>
      )}
    </TourSectionCard>
  );
}
