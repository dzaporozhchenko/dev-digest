/* hooks/brief.ts — PR Brief state (poll while generating) + generate mutation. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { pollDecision } from "./onboarding";
import type { PrBriefGenerateAccepted, PrBriefState } from "@devdigest/shared";

export const BRIEF_POLL_TIMEOUT_MS = 120_000;

export function usePrBrief(prId: string | null | undefined, headSha: string | null | undefined) {
  const sinceRef = React.useRef<number | null>(null);
  const [timedOut, setTimedOut] = React.useState(false);

  const query = useQuery({
    queryKey: ["pr-brief", prId, headSha] as const,
    queryFn: () => api.get<PrBriefState>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    refetchInterval: (q) => {
      const data = q.state.data;
      if (data?.state !== "generating") {
        sinceRef.current = null;
        return false;
      }
      sinceRef.current ??= Date.now();
      return pollDecision(data, sinceRef.current, Date.now(), BRIEF_POLL_TIMEOUT_MS).intervalMs;
    },
  });

  const state = query.data?.state;
  React.useEffect(() => {
    if (state !== "generating") {
      setTimedOut(false);
      return;
    }
    sinceRef.current ??= Date.now();
    const remaining = Math.max(0, BRIEF_POLL_TIMEOUT_MS - (Date.now() - sinceRef.current));
    const t = setTimeout(() => setTimedOut(true), remaining);
    return () => clearTimeout(t);
  }, [state]);

  return { ...query, timedOut };
}

export function useGeneratePrBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrBriefGenerateAccepted>(`/pulls/${prId}/brief/generate`),
    onSettled: () => qc.invalidateQueries({ queryKey: ["pr-brief", prId] }),
  });
}
