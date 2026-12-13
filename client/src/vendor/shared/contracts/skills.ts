import { z } from 'zod';
import { SkillSource, SkillType } from './knowledge.js';

// ---- Skills management (Skills page + agent editor "Skills" tab) ----

/** Skill names are slugs: they label prompt blocks and trace entries. */
export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SKILL_NAME_MAX = 64;
export const SKILL_DESCRIPTION_MAX = 300;
export const SKILL_BODY_MAX = 20_000;

/** A skill as listed/edited on the Skills page (Skill + bookkeeping). */
export const SkillDetail = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
  /** How many agents link this skill (any per-agent state). */
  agent_count: z.number().int(),
  /** Project Context Folder — attached repo-relative markdown paths, in order.
      Every agent using this skill inherits them. */
  context_docs: z.array(z.string()).optional(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type SkillDetail = z.infer<typeof SkillDetail>;

/** Create payload (update accepts the same fields, all optional). */
export const SkillInput = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(SKILL_NAME_MAX)
    .regex(SKILL_NAME_PATTERN, 'Use kebab-case: lower-case letters, digits and dashes'),
  description: z.string().trim().min(1).max(SKILL_DESCRIPTION_MAX),
  type: SkillType,
  body: z.string().trim().min(1).max(SKILL_BODY_MAX),
  source: SkillSource.optional(),
  enabled: z.boolean().optional(),
});
export type SkillInput = z.infer<typeof SkillInput>;

/** A skill as linked to one agent: link state + the skill fields the tab shows. */
export const AgentSkill = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
  /** Per-agent toggle. */
  enabled: z.boolean(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  /** The skill's global toggle (Skills page). */
  skill_enabled: z.boolean(),
});
export type AgentSkill = z.infer<typeof AgentSkill>;

/** Replace an agent's skill set: order = array index. */
export const AgentSkillsInput = z.object({
  skills: z.array(
    z.object({ skill_id: z.string().uuid(), enabled: z.boolean().default(true) }),
  ),
});
export type AgentSkillsInput = z.infer<typeof AgentSkillsInput>;

/** Import upload: one .md or .zip file, base64-encoded. */
export const SkillImportRequest = z.object({
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1),
});
export type SkillImportRequest = z.infer<typeof SkillImportRequest>;

/**
 * Result of parsing an upload. NOT persisted: the UI shows it for review and
 * saves through the normal create endpoint only after the user confirms.
 */
export const SkillImportPreview = z.object({
  name: z.string(),
  description: z.string(),
  type: SkillType,
  body: z.string(),
  /** The file inside the upload the skill was read from (e.g. `SKILL.md`). */
  source_file: z.string(),
  /** Every other file in the archive — listed, never stored or executed. */
  ignored_files: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;
