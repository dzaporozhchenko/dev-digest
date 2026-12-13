/* hooks/project-context.ts — Project Context Folder: the markdown docs found in
   a repo checkout (specs/, docs/, insights/ by default) and one doc's text for
   preview. Attaching docs is part of the agent / skill config (useUpdateAgent /
   useUpdateSkill with `context_docs`). */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { ContextDocContent, ContextDocList } from "@devdigest/shared";

export function useContextDocs(repoId: string | null | undefined) {
  return useQuery({
    queryKey: ["context-docs", repoId],
    queryFn: () => api.get<ContextDocList>(`/repos/${repoId}/context-docs`),
    enabled: !!repoId,
  });
}

export function useContextDocContent(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: ["context-doc", repoId, path],
    queryFn: () =>
      api.get<ContextDocContent>(
        `/repos/${repoId}/context-docs/content?path=${encodeURIComponent(path ?? "")}`,
      ),
    enabled: !!repoId && !!path,
  });
}
