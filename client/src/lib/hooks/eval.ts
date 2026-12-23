/* hooks/eval.ts — React Query hooks for the eval pipeline (cases, runs, dashboard). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AgentEvalCase,
  AgentEvalCaseInput,
  EvalCaseDraft,
  EvalOverview,
  EvalRunDetail,
  EvalRunStarted,
  EvalRunSummary,
} from "@devdigest/shared";

/** Poll interval while a listed run is still queued/running (AC-34: ≤ 5 s). */
export const RUNS_POLL_MS = 3000;

export function runsRefetchInterval(runs: EvalRunSummary[] | undefined): number | false {
  return runs?.some((r) => r.status === "queued" || r.status === "running") ? RUNS_POLL_MS : false;
}

/** Read-only: the draft is never persisted until the user saves it. */
export function useEvalDraft(findingId: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-draft", findingId],
    queryFn: () => api.get<EvalCaseDraft>(`/findings/${findingId}/eval-draft`),
    enabled: !!findingId,
    retry: false,
    gcTime: 0,
  });
}

export function useEvalCases(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-cases", agentId],
    queryFn: () => api.get<AgentEvalCase[]>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

function useInvalidateEval() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["eval-cases"] });
    void qc.invalidateQueries({ queryKey: ["eval-runs"] });
    void qc.invalidateQueries({ queryKey: ["eval-overview"] });
  };
}

export function useCreateEvalCase(agentId: string) {
  const invalidate = useInvalidateEval();
  return useMutation({
    mutationFn: (input: AgentEvalCaseInput) =>
      api.post<AgentEvalCase>(`/agents/${agentId}/eval-cases`, input),
    onSuccess: invalidate,
  });
}

export function useUpdateEvalCase() {
  const invalidate = useInvalidateEval();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AgentEvalCaseInput }) =>
      api.put<AgentEvalCase>(`/eval-cases/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useDeleteEvalCase() {
  const invalidate = useInvalidateEval();
  return useMutation({
    mutationFn: (id: string) => api.del<{ deleted: string }>(`/eval-cases/${id}`),
    onSuccess: invalidate,
  });
}

export function useStartEvalRun(agentId: string) {
  const invalidate = useInvalidateEval();
  return useMutation({
    mutationFn: () => api.post<EvalRunStarted>(`/agents/${agentId}/eval-runs`),
    onSuccess: invalidate,
  });
}

export function useEvalRuns(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-runs", agentId],
    queryFn: () => api.get<EvalRunSummary[]>(`/agents/${agentId}/eval-runs`),
    enabled: !!agentId,
    refetchInterval: (q) => runsRefetchInterval(q.state.data),
  });
}

export function useEvalRun(runId: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-run", runId],
    queryFn: () => api.get<EvalRunDetail>(`/eval-runs/${runId}`),
    enabled: !!runId,
  });
}

export function useEvalOverview() {
  return useQuery({
    queryKey: ["eval-overview"],
    queryFn: () => api.get<EvalOverview>("/eval/overview"),
    refetchInterval: (q) =>
      q.state.data?.recent_runs && runsRefetchInterval(q.state.data.recent_runs),
  });
}
