/* hooks/skills.ts — React Query hooks for the Skills page and the agent
   editor's Skills tab. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AgentSkill,
  SkillDetail,
  SkillImportPreview,
  SkillInput,
} from "@devdigest/shared";

export function useSkills() {
  return useQuery({
    queryKey: ["skills"],
    queryFn: () => api.get<SkillDetail[]>("/skills"),
  });
}

/** Skills and agent links feed each other's counts — refresh both after a write. */
function invalidateSkillViews(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["skills"] });
  void qc.invalidateQueries({ queryKey: ["agent-skills"] });
  void qc.invalidateQueries({ queryKey: ["agents"] });
}

export function useCreateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SkillInput) => api.post<SkillDetail>("/skills", input),
    onSuccess: () => invalidateSkillViews(qc),
  });
}

export interface UpdateSkillInput {
  id: string;
  patch: Partial<Pick<SkillDetail, "name" | "description" | "type" | "body" | "enabled" | "context_docs">>;
}

export function useUpdateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateSkillInput) => api.put<SkillDetail>(`/skills/${id}`, patch),
    onSuccess: () => invalidateSkillViews(qc),
  });
}

export function useDeleteSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/skills/${id}`),
    onSuccess: () => invalidateSkillViews(qc),
  });
}

/** Parse an uploaded .md / .zip into a preview. Stores nothing server-side. */
export function useImportSkillPreview() {
  return useMutation({
    mutationFn: async (file: File) =>
      api.post<SkillImportPreview>("/skills/import/preview", {
        filename: file.name,
        content_base64: await fileToBase64(file),
      }),
  });
}

/** Ordered skill links for one agent (per-agent toggle + skill metadata). */
export function useAgentSkills(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["agent-skills", agentId],
    queryFn: () => api.get<AgentSkill[]>(`/agents/${agentId}/skills`),
    enabled: !!agentId,
  });
}

export interface SetAgentSkillsInput {
  agentId: string;
  /** Full ordered set — order = index. */
  skills: { skill_id: string; enabled: boolean }[];
}

export function useSetAgentSkills() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, skills }: SetAgentSkillsInput) =>
      api.post<AgentSkill[]>(`/agents/${agentId}/skills`, { skills }),
    onSuccess: (data, { agentId }) => {
      qc.setQueryData(["agent-skills", agentId], data);
      void qc.invalidateQueries({ queryKey: ["skills"] });
      void qc.invalidateQueries({ queryKey: ["agents"] });
      // Changing the active skill set bumps the agent's version.
      void qc.invalidateQueries({ queryKey: ["agent", agentId] });
    },
  });
}

/** Base64 of a File's bytes (no data: prefix). */
export async function fileToBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}
