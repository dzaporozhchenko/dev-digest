import type { SkillDetail, SkillSource, SkillType } from '@devdigest/shared';
import type { SkillWithCount } from './repository.js';

/** Pure helpers for the skills module — row ⇄ DTO mapping and error sniffing. */

export function toSkillDto({ skill, agentCount }: SkillWithCount): SkillDetail {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    type: skill.type as SkillType,
    source: skill.source as SkillSource,
    body: skill.body,
    enabled: skill.enabled,
    version: skill.version,
    evidence_files: skill.evidenceFiles ?? null,
    agent_count: agentCount,
    context_docs: skill.contextDocs ?? [],
    created_at: skill.createdAt.toISOString(),
    updated_at: skill.updatedAt.toISOString(),
  };
}

/**
 * True for a Postgres unique-violation (23505). drizzle may surface the driver
 * error directly or wrapped with the original as `cause`.
 */
export function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 3 && e && typeof e === 'object'; i++) {
    if ((e as { code?: unknown }).code === '23505') return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** Upper bound of the decoded size of a base64 string, computed without decoding. */
export function decodedBase64Length(b64: string): number {
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.floor((b64.length * 3) / 4) - padding;
}
