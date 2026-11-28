import { z } from 'zod';
import { ConventionCandidate } from './knowledge.js';
import { SkillInput } from './skills.js';

// ---- Conventions extractor (repo page "Conventions" + skill from accepted) ----
//
// Extends `ConventionCandidate` (knowledge.ts) without changing it: `accepted`
// stays the stable boolean, `status` adds the third state (rejected) the
// extractor needs so a re-scan doesn't resurface a rule the user already turned
// down.

export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

export const CONVENTION_RULE_MAX = 500;

/** A stored, evidence-checked candidate as the Conventions page shows it. */
export const Convention = ConventionCandidate.extend({
  status: ConventionStatus,
  /** 1-based line range of the snippet inside `evidence_path` (for the GitHub link). */
  evidence_line_start: z.number().int().nullable(),
  evidence_line_end: z.number().int().nullable(),
  created_at: z.string(),
});
export type Convention = z.infer<typeof Convention>;

export const ConventionRunStatus = z.enum(['queued', 'running', 'done', 'failed']);
export type ConventionRunStatus = z.infer<typeof ConventionRunStatus>;

/** The latest extraction run for a repo (backed by the `jobs` table). */
export const ConventionRun = z.object({
  job_id: z.string(),
  status: ConventionRunStatus,
  error: z.string().nullable(),
  scheduled_at: z.string(),
  finished_at: z.string().nullable(),
  /** Files sent to the model (configs + ranked samples). */
  samples: z.number().int().nullable(),
  /** Candidates the model proposed / kept after the evidence check. */
  proposed: z.number().int().nullable(),
  kept: z.number().int().nullable(),
});
export type ConventionRun = z.infer<typeof ConventionRun>;

/** GET /repos/:id/conventions */
export const ConventionList = z.object({
  candidates: z.array(Convention),
  /** null until extraction has run at least once for this repo. */
  last_run: ConventionRun.nullable(),
});
export type ConventionList = z.infer<typeof ConventionList>;

/** POST /repos/:id/conventions/extract → 202 */
export const ConventionExtractAccepted = z.object({
  job_id: z.string(),
  status: ConventionRunStatus,
});
export type ConventionExtractAccepted = z.infer<typeof ConventionExtractAccepted>;

/** PATCH /conventions/:id — edit the rule text and/or accept/reject. */
export const ConventionPatch = z
  .object({
    rule: z.string().trim().min(1).max(CONVENTION_RULE_MAX).optional(),
    status: ConventionStatus.optional(),
  })
  .refine((p) => p.rule !== undefined || p.status !== undefined, {
    message: 'Provide rule and/or status',
  });
export type ConventionPatch = z.infer<typeof ConventionPatch>;

/** What the model returns (one structured call per run). Ids/state are ours. */
export const ConventionExtractionItem = z.object({
  rule: z.string().min(1),
  evidence_path: z.string().min(1),
  evidence_snippet: z.string().min(1),
  confidence: z.number().min(0).max(1),
});
export type ConventionExtractionItem = z.infer<typeof ConventionExtractionItem>;

export const ConventionExtraction = z.object({
  conventions: z.array(ConventionExtractionItem),
});
export type ConventionExtraction = z.infer<typeof ConventionExtraction>;

/**
 * POST /repos/:id/conventions/skills — save a skill built from accepted
 * conventions. Type (`convention`) and source (`extracted`) are set by the
 * server; only accepted ids of this repo are allowed in.
 */
export const ConventionSkillRequest = SkillInput.pick({
  name: true,
  description: true,
  body: true,
}).extend({
  convention_ids: z.array(z.string().uuid()).min(1).max(200),
});
export type ConventionSkillRequest = z.infer<typeof ConventionSkillRequest>;
