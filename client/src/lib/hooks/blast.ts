/* hooks/blast.ts — Blast radius (repo-intel index projection) and Prior PRs for a PR.
   `headSha` is part of both keys so a new push re-fetches. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadiusResponse, PrHistoryResponse } from "@devdigest/shared";

export function useBlastRadius(prId: string | null | undefined, headSha: string | null | undefined) {
  return useQuery({
    queryKey: ["blast", prId, headSha] as const,
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}

/** GitHub-backed and slow: cached for 5 min, never retried (failure → empty list server-side). */
export function usePrHistory(prId: string | null | undefined, headSha: string | null | undefined) {
  return useQuery({
    queryKey: ["pr-history", prId, headSha] as const,
    queryFn: () => api.get<PrHistoryResponse>(`/pulls/${prId}/history`),
    enabled: !!prId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
