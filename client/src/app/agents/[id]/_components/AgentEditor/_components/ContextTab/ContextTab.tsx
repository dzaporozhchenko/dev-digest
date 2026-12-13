/* ContextTab — Project Context Folder for one agent: hand-pick the repo's
   markdown docs (specs/, docs/, insights/) that this agent's reviews read.
   Stores paths only; the run executor reads the files before each run. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent } from "@devdigest/shared";
import { ContextDocsPicker } from "@/components/context-docs";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { useToast } from "@/lib/toast";

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("projectContext.picker");
  const toast = useToast();
  const update = useUpdateAgent();
  return (
    <ContextDocsPicker
      variant="agent"
      saved={agent.context_docs ?? []}
      saving={update.isPending}
      onSave={(paths) =>
        update.mutate(
          { id: agent.id, patch: { context_docs: paths } },
          { onSuccess: () => toast.success(t("saved")) },
        )
      }
    />
  );
}
