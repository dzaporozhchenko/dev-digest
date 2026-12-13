/* DocTypeBadge — coloured project-document type chip (design: specs = blue,
   docs = green, insights = amber, other = grey). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { ContextDocType } from "@devdigest/shared";

export const DOC_TYPE_COLORS: Record<ContextDocType, { color: string; bg: string }> = {
  specs: { color: "var(--accent-text)", bg: "var(--accent-bg)" },
  docs: { color: "var(--ok)", bg: "var(--ok-bg)" },
  insights: { color: "var(--warn)", bg: "var(--warn-bg)" },
  other: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
};

export function DocTypeBadge({ type }: { type: ContextDocType }) {
  const t = useTranslations("projectContext");
  const c = DOC_TYPE_COLORS[type];
  return (
    <Badge color={c.color} bg={c.bg}>
      {t(`type.${type}`)}
    </Badge>
  );
}
