"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useToast } from "@/lib/toast";

/** Copies the current tour URL; without a clipboard shows it in a selectable field. */
export function ShareLinkButton() {
  const t = useTranslations("onboarding");
  const toast = useToast();
  const [fallbackUrl, setFallbackUrl] = React.useState<string | null>(null);

  const share = async () => {
    const url = window.location.href;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(url);
      setFallbackUrl(null);
      toast.success(t("share.copied"));
    } catch {
      setFallbackUrl(url);
    }
  };

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <Button kind="secondary" size="sm" icon="Link" onClick={share}>
        {t("share.button")}
      </Button>
      {fallbackUrl && (
        <input
          readOnly
          aria-label={t("share.fallbackLabel")}
          value={fallbackUrl}
          onFocus={(e) => e.currentTarget.select()}
          className="mono"
          style={{
            fontSize: 12,
            padding: "5px 9px",
            borderRadius: 6,
            border: "1px solid var(--border)",
            background: "var(--bg-surface)",
            color: "var(--text-primary)",
            minWidth: 260,
          }}
        />
      )}
    </span>
  );
}
