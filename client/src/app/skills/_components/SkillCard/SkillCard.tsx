/* SkillCard — one tile in the Skills grid: name, type, description, attached
   agent count, global enabled toggle. Click opens the preview drawer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import type { SkillDetail } from "@devdigest/shared";
import { SkillTypeBadge } from "../../../../components/skill-type-badge";
import { s } from "./styles";

export function SkillCard({
  skill,
  active,
  onOpen,
  onToggle,
}: {
  skill: SkillDetail;
  active?: boolean;
  onOpen: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const t = useTranslations("skills");
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      style={s.card(!!active, skill.enabled)}
    >
      <div style={s.header}>
        <span className="mono" style={s.name}>
          {skill.name}
        </span>
        <div onClick={(e) => e.stopPropagation()} aria-label={t("card.toggle", { name: skill.name })}>
          <Toggle on={skill.enabled} onChange={onToggle} size={14} />
        </div>
      </div>
      <p style={s.description}>{skill.description}</p>
      <div style={s.meta}>
        <SkillTypeBadge type={skill.type} />
        <span style={s.metaText}>
          <Icon.Cpu size={12} /> {t("card.agents", { count: skill.agent_count })}
        </span>
        {skill.source !== "manual" && (
          <span style={s.metaText}>
            <Icon.Upload size={12} /> {t(`source.${skill.source}`)}
          </span>
        )}
      </div>
    </div>
  );
}
