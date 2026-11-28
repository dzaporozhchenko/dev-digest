import type { SkillDetail } from "@devdigest/shared";

/** Case-insensitive filter over a skill's name, description and type. */
export function filterSkills(skills: SkillDetail[], search: string): SkillDetail[] {
  const q = search.trim().toLowerCase();
  if (!q) return skills;
  return skills.filter((sk) => `${sk.name} ${sk.description} ${sk.type}`.toLowerCase().includes(q));
}
