/* hooks/smart-diff.ts — PR files grouped by role (server-side, deterministic, no LLM).
   `headSha` is part of the key so a new push re-fetches the roles. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SmartDiffResponse } from "@devdigest/shared";

export function useSmartDiff(prId: string | null | undefined, headSha: string | null | undefined) {
  return useQuery({
    queryKey: ["smart-diff", prId, headSha] as const,
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });
}
