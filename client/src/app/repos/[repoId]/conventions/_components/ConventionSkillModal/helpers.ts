import type { Convention } from "@devdigest/shared";
import { DEFAULT_SKILL_NAME, SKILL_NAME_MAX } from "./constants";

/** kebab-case slug for skill names (mirrors SKILL_NAME_PATTERN). */
export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SKILL_NAME_MAX);
}

/**
 * First free name among `repo-conventions`, `<repo>-conventions`, then
 * `<repo>-conventions-2`, `-3`, … — so building a second skill doesn't collide.
 */
export function defaultSkillName(repoName: string, taken: ReadonlySet<string>): string {
  const repoBased = slugify(`${repoName}-conventions`) || DEFAULT_SKILL_NAME;
  for (const name of [DEFAULT_SKILL_NAME, repoBased]) {
    if (!taken.has(name)) return name;
  }
  for (let i = 2; ; i++) {
    const name = `${repoBased}-${i}`;
    if (!taken.has(name)) return name;
  }
}

function evidenceRef(c: Convention): string {
  if (c.evidence_line_start == null) return c.evidence_path;
  return c.evidence_line_end != null && c.evidence_line_end !== c.evidence_line_start
    ? `${c.evidence_path}:${c.evidence_line_start}-${c.evidence_line_end}`
    : `${c.evidence_path}:${c.evidence_line_start}`;
}

/** Markdown body of the future skill: a title, a directive, one bullet per rule. */
export function buildSkillBody(
  text: { title: string; intro: string; evidence: string },
  conventions: Convention[],
): string {
  const rules = conventions
    .map((c) => `- ${c.rule}\n  ${text.evidence}: \`${evidenceRef(c)}\``)
    .join("\n");
  return `# ${text.title}\n\n${text.intro}\n\n${rules}\n`;
}
