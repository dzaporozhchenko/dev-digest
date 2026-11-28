import type { AgentSkill } from "@devdigest/shared";

/** One attached skill in the tab's draft (order = array index). */
export interface DraftLink {
  skill_id: string;
  enabled: boolean;
}

export function draftFromLinks(links: AgentSkill[]): DraftLink[] {
  return [...links]
    .sort((a, b) => a.order - b.order)
    .map((l) => ({ skill_id: l.skill_id, enabled: l.enabled }));
}

/** Move the item at `from` to index `to` (both clamped); returns a new array. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return list;
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (target === from) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item as T);
  return next;
}

/** Attach (append, enabled) or detach a skill. */
export function toggleAttach(draft: DraftLink[], skillId: string): DraftLink[] {
  return draft.some((d) => d.skill_id === skillId)
    ? draft.filter((d) => d.skill_id !== skillId)
    : [...draft, { skill_id: skillId, enabled: true }];
}

export function setEnabled(draft: DraftLink[], skillId: string, enabled: boolean): DraftLink[] {
  return draft.map((d) => (d.skill_id === skillId ? { ...d, enabled } : d));
}

export function sameDraft(a: DraftLink[], b: DraftLink[]): boolean {
  return (
    a.length === b.length &&
    a.every((d, i) => d.skill_id === b[i]?.skill_id && d.enabled === b[i]?.enabled)
  );
}
