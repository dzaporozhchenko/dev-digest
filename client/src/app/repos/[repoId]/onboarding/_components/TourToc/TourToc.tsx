"use client";

import React from "react";
import { useTranslations } from "next-intl";

export interface TocItem {
  kind: string;
  title: string;
}

/** Sticky "On this page" nav; highlights the section in view (IntersectionObserver when available). */
export function TourToc({ items }: { items: TocItem[] }) {
  const t = useTranslations("onboarding");
  const [active, setActive] = React.useState<string | null>(items[0]?.kind ?? null);

  React.useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: "0px 0px -60% 0px" },
    );
    for (const it of items) {
      const el = document.getElementById(it.kind);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [items]);

  return (
    <nav
      aria-label={t("toc.title")}
      style={{ position: "sticky", top: 16, alignSelf: "flex-start", width: 180, flexShrink: 0 }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          color: "var(--text-muted)",
          marginBottom: 8,
        }}
      >
        {t("toc.title")}
      </div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        {items.map((it) => (
          <li key={it.kind}>
            <a
              href={`#${it.kind}`}
              aria-current={active === it.kind ? "location" : undefined}
              onClick={(e) => {
                const el = document.getElementById(it.kind);
                if (el) {
                  e.preventDefault();
                  el.scrollIntoView?.({ behavior: "smooth", block: "start" });
                  setActive(it.kind);
                }
              }}
              style={{
                display: "block",
                padding: "5px 9px",
                borderRadius: 6,
                fontSize: 12.5,
                textDecoration: "none",
                color: active === it.kind ? "var(--accent-text)" : "var(--text-secondary)",
                background: active === it.kind ? "var(--accent-bg)" : "transparent",
              }}
            >
              {it.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
