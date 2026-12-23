"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Risk } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { resolveRef } from "@/lib/brief-refs";
import { InlineCodeText } from "../InlineCodeText";
import { SEV_COLOR, s } from "./styles";

const ICONS = { security: Icon.Shield, db_migration: Icon.Database, breaking_api: Icon.AlertOctagon, perf: Icon.Zap, deps: Icon.Boxes } as const;

interface Props {
  risks: readonly Risk[];
  /** Paths present in this PR's diff; refs outside it are blast-only. */
  diffPaths: readonly string[];
  onOpen: (file: string, line: number | null) => void;
}

export function RiskPillRow({ risks, diffPaths, onOpen }: Props) {
  const t = useTranslations("brief");
  const [open, setOpen] = useState<number | null>(null);
  const current = open === null ? null : risks[open];

  return (
    <div>
      <div style={s.row}>
        {risks.map((r, i) => {
          const color = SEV_COLOR[r.severity];
          const KindIcon = ICONS[r.kind as keyof typeof ICONS] ?? Icon.AlertTriangle;
          return (
            <button
              key={i}
              type="button"
              aria-expanded={open === i}
              style={s.pill(color, open === i)}
              onClick={() => setOpen(open === i ? null : i)}
            >
              <span aria-label={t(`severity.${r.severity}`)} role="img" style={s.icon(color)}>
                <KindIcon size={13} />
              </span>
              <InlineCodeText text={r.title} />
            </button>
          );
        })}
      </div>
      {current && (
        <div style={s.detail}>
          <InlineCodeText text={current.explanation} />
          <div style={s.refs}>
            {current.file_refs.map((ref, i) => {
              const hit = resolveRef(ref, diffPaths);
              return hit ? (
                <button key={i} type="button" style={s.ref} onClick={() => onOpen(hit.file, hit.line)}>
                  {ref}
                </button>
              ) : (
                <span key={i} role="status" style={s.muted}>
                  {ref} — {t("notInDiff")}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
