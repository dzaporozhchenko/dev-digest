"use client";

import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import { InlineCodeText } from "../InlineCodeText";

const s = {
  list: { margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  btn: {
    display: "block",
    textAlign: "left",
    background: "none",
    border: "none",
    padding: 0,
    cursor: "pointer",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  file: { fontFamily: "var(--font-mono)", fontSize: 12.5, color: "var(--accent)" } satisfies CSSProperties,
  reason: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  marker: { marginLeft: 8, fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
};

interface Props {
  items: readonly ReviewFocusItem[];
  diffPaths: readonly string[];
  onOpen: (file: string, line: number | null) => void;
}

export function ReviewFocusList({ items, diffPaths, onOpen }: Props) {
  const t = useTranslations("brief");
  return (
    <ol style={s.list}>
      {items.map((it, i) => {
        const inDiff = diffPaths.includes(it.file);
        return (
          <li key={i}>
            <button
              type="button"
              style={s.btn}
              aria-label={t("focusRow.aria", { file: it.file, line: it.line ?? 1 })}
              disabled={!inDiff}
              onClick={() => onOpen(it.file, it.line)}
            >
              <span style={s.file}>
                {it.file}
                {it.line !== null && `:${it.line}`}
              </span>
              {!inDiff && <span style={s.marker}>{t("notInDiffMarker")}</span>}
              <span style={s.reason}>
                {" "}
                <InlineCodeText text={it.reason} />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
