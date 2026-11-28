/* hooks/conventions.ts — React Query hooks for the repo Conventions page:
   list (+ polling while an extraction run is in flight), start a run,
   edit/accept/reject one candidate, and save accepted ones as a skill. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  Convention,
  ConventionExtractAccepted,
  ConventionList,
  ConventionPatch,
  ConventionSkillRequest,
  SkillDetail,
} from "@devdigest/shared";

/** How often the list is re-read while a run is queued/running. */
export const CONVENTIONS_POLL_MS = 1500;

const key = (repoId: string) => ["conventions", repoId] as const;

export function isRunInFlight(list: ConventionList | undefined): boolean {
  const s = list?.last_run?.status;
  return s === "queued" || s === "running";
}

export function useConventions(repoId: string) {
  return useQuery({
    queryKey: key(repoId),
    queryFn: () => api.get<ConventionList>(`/repos/${repoId}/conventions`),
    enabled: !!repoId,
    refetchInterval: (q) => (isRunInFlight(q.state.data) ? CONVENTIONS_POLL_MS : false),
  });
}

export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ConventionExtractAccepted>(`/repos/${repoId}/conventions/extract`),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(repoId) }),
  });
}

export function useUpdateConvention(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ConventionPatch }) =>
      api.patch<Convention>(`/conventions/${id}`, patch),
    // Optimistic: the card flips immediately; rolled back if the server says no.
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: key(repoId) });
      const prev = qc.getQueryData<ConventionList>(key(repoId));
      if (prev) {
        qc.setQueryData<ConventionList>(key(repoId), {
          ...prev,
          candidates: prev.candidates.map((c) =>
            c.id !== id
              ? c
              : {
                  ...c,
                  ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
                  ...(patch.status !== undefined
                    ? { status: patch.status, accepted: patch.status === "accepted" }
                    : {}),
                },
          ),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(key(repoId), ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key(repoId) }),
  });
}

export function useCreateConventionSkill(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: ConventionSkillRequest) =>
      api.post<SkillDetail>(`/repos/${repoId}/conventions/skills`, req),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["skills"] });
      void qc.invalidateQueries({ queryKey: ["agent-skills"] });
      void qc.invalidateQueries({ queryKey: ["agents"] });
    },
  });
}
