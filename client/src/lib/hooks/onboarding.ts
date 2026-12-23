/* hooks/onboarding.ts — Onboarding Tour state (poll while generating) + generate mutation. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { OnboardingGenerateAccepted, OnboardingTourState } from "@devdigest/shared";

export const TOUR_POLL_MS = 2000;
export const TOUR_POLL_TIMEOUT_MS = 180_000;

/**
 * Pure polling decision. `sinceMs` = when we first saw `generating` (null = just now).
 * Polls every 2s while generating and < 180s have passed; otherwise stops.
 */
export function pollDecision(
  data: Pick<OnboardingTourState, "state"> | undefined,
  sinceMs: number | null,
  now: number,
  timeoutMs = TOUR_POLL_TIMEOUT_MS,
): { intervalMs: number | false; timedOut: boolean } {
  if (data?.state !== "generating") return { intervalMs: false, timedOut: false };
  if (sinceMs == null || now - sinceMs < timeoutMs) {
    return { intervalMs: TOUR_POLL_MS, timedOut: false };
  }
  return { intervalMs: false, timedOut: true };
}

export function useOnboardingTour(repoId: string | null | undefined) {
  const sinceRef = React.useRef<number | null>(null);
  const [timedOut, setTimedOut] = React.useState(false);

  const query = useQuery({
    queryKey: ["onboarding-tour", repoId] as const,
    queryFn: () => api.get<OnboardingTourState>(`/repos/${repoId}/onboarding`),
    enabled: !!repoId,
    refetchInterval: (q) => {
      const data = q.state.data;
      if (data?.state !== "generating") {
        sinceRef.current = null;
        return false;
      }
      sinceRef.current ??= Date.now();
      return pollDecision(data, sinceRef.current, Date.now()).intervalMs;
    },
  });

  const state = query.data?.state;
  React.useEffect(() => {
    if (state !== "generating") {
      setTimedOut(false);
      return;
    }
    sinceRef.current ??= Date.now();
    const remaining = Math.max(0, TOUR_POLL_TIMEOUT_MS - (Date.now() - sinceRef.current));
    const t = setTimeout(() => setTimedOut(true), remaining);
    return () => clearTimeout(t);
  }, [state]);

  return { ...query, timedOut };
}

export function useGenerateOnboardingTour(repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<OnboardingGenerateAccepted>(`/repos/${repoId}/onboarding/generate`),
    onSettled: () => qc.invalidateQueries({ queryKey: ["onboarding-tour", repoId] }),
  });
}
