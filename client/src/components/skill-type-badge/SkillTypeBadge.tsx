/* SkillTypeBadge — coloured skill-type chip, shared by the Skills page and the
   agent editor's Skills tab. Colours are design tokens (design: rubric = blue,
   convention = green, security = red, custom = grey). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";

export const SKILL_TYPE_COLORS: Record<SkillType, { color: string; bg: string }> = {
  rubric: { color: "var(--accent-text)", bg: "var(--accent-bg)" },
  convention: { color: "var(--ok)", bg: "var(--ok-bg)" },
  security: { color: "var(--crit)", bg: "var(--crit-bg)" },
  custom: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
};

export function SkillTypeBadge({ type }: { type: SkillType }) {
  const t = useTranslations("skills");
  const c = SKILL_TYPE_COLORS[type];
  return (
    <Badge color={c.color} bg={c.bg}>
      {t(`type.${type}`)}
    </Badge>
  );
}
