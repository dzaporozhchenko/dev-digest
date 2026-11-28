import type { SkillType } from "@devdigest/shared";

export const SKILL_TYPES: readonly SkillType[] = ["rubric", "convention", "security", "custom"];

/**
 * Mirrors SKILL_NAME_PATTERN in @devdigest/shared (contracts/skills.ts). It is
 * copied, not imported: the client may only `import type` from the shared
 * mirror (its `.js` specifiers don't resolve in the Next build). The server
 * re-validates every save, so this is a UX hint, not the gate.
 */
export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface SkillFormValues {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export const EMPTY_SKILL: SkillFormValues = { name: "", description: "", type: "custom", body: "" };
