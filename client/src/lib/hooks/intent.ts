/* hooks/intent.ts — React Query hooks for the PR Intent card: read the cached
   intent, and (re-)derive it (enqueue a job, then poll until `derived_at` moves). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { IntentDeriveAccepted, PrIntentResponse } from "@devdigest/shared";

/** Poll cadence / ceiling while a derivation job runs. */
export const INTENT_POLL_MS = 1500;
export const INTENT_POLL_MAX_MS = 60_000;

const key = (prId: string | null) => ["intent", prId] as const;
const path = (prId: string) => `/pulls/${prId}/intent`;

export function useIntent(prId: string | null) {
  return useQuery({
    queryKey: key(prId),
    queryFn: () => api.get<PrIntentResponse>(path(prId as string)),
    enabled: !!prId,
  });
}

/** Re-derive (force) and wait — up to 60 s — until the stored intent changes. */
export function useDeriveIntent(prId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<PrIntentResponse> => {
      const id = prId as string;
      const before = qc.getQueryData<PrIntentResponse>(key(prId))?.derived_at ?? null;
      await api.post<IntentDeriveAccepted>(`${path(id)}/derive`, { force: true });
      const deadline = Date.now() + INTENT_POLL_MAX_MS;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, INTENT_POLL_MS));
        const cur = await api.get<PrIntentResponse>(path(id));
        qc.setQueryData(key(prId), cur);
        if (cur && cur.derived_at !== before) return cur;
      }
      return qc.getQueryData<PrIntentResponse>(key(prId)) ?? null;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key(prId) }),
  });
}
