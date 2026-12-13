/* Pure helpers for the Project Context page. */
import type { Agent, ContextDoc, ContextDocType, SkillDetail } from "@devdigest/shared";

/** Group docs by type, in a fixed order (specs, docs, insights, other); empty groups dropped. */
export function groupByType(docs: ContextDoc[]): { type: ContextDocType; docs: ContextDoc[] }[] {
  const order: ContextDocType[] = ["specs", "docs", "insights", "other"];
  return order
    .map((type) => ({ type, docs: docs.filter((d) => d.type === type) }))
    .filter((g) => g.docs.length > 0);
}

/** Agents and skills that attach `path` (by name, for the "Used by" hover). */
export function usageOf(
  path: string,
  agents: Pick<Agent, "name" | "context_docs">[],
  skills: Pick<SkillDetail, "name" | "context_docs">[],
): { agents: string[]; skills: string[] } {
  return {
    agents: agents.filter((a) => a.context_docs?.includes(path)).map((a) => a.name),
    skills: skills.filter((s) => s.context_docs?.includes(path)).map((s) => s.name),
  };
}
