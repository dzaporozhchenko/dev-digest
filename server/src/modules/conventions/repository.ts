import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ConventionStatus } from '@devdigest/shared';
import { EXTRACT_JOB_KIND } from './constants.js';
import { evidenceKey, ruleKey, type ConventionRow, type ExtractStats, type JobRow } from './helpers.js';
import type { VerifiedCandidate } from './verify.js';

/**
 * Conventions data-access. Owns `conventions`; reads the `jobs` rows of kind
 * `conventions.extract` (run status) and merges run stats into their payload.
 * Workspace-scoped throughout.
 */
export class ConventionsRepository {
  constructor(private db: Db) {}

  async listByRepo(workspaceId: string, repoId: string): Promise<ConventionRow[]> {
    return this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId)))
      .orderBy(desc(t.conventions.confidence), t.conventions.createdAt);
  }

  async getById(workspaceId: string, id: string): Promise<ConventionRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id)));
    return row;
  }

  async update(
    workspaceId: string,
    id: string,
    patch: { rule?: string; status?: ConventionStatus },
  ): Promise<ConventionRow | undefined> {
    const [row] = await this.db
      .update(t.conventions)
      .set({
        ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
        ...(patch.status !== undefined
          ? { status: patch.status, accepted: patch.status === 'accepted' }
          : {}),
      })
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id)))
      .returning();
    return row;
  }

  /**
   * Store the result of one scan. In one transaction: drop the repo's still
   * pending candidates, then insert the new ones — except those whose rule
   * matches a row the user already accepted or rejected (or a duplicate within
   * this batch). Returns how many rows were inserted.
   */
  async replacePending(
    workspaceId: string,
    repoId: string,
    candidates: VerifiedCandidate[],
  ): Promise<number> {
    return this.db.transaction(async (tx) => {
      const scope = and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId));
      const decided = await tx
        .select({
          rule: t.conventions.rule,
          path: t.conventions.evidencePath,
          start: t.conventions.evidenceLineStart,
          end: t.conventions.evidenceLineEnd,
        })
        .from(t.conventions)
        .where(and(scope, inArray(t.conventions.status, ['accepted', 'rejected'])));
      // Two keys: the rule text, and the evidence location — the latter still
      // matches after the user edited an accepted rule's wording.
      const seenRules = new Set(decided.map((d) => ruleKey(d.rule)));
      const seenEvidence = new Set(decided.map((d) => evidenceKey(d.path, d.start, d.end)));

      await tx.delete(t.conventions).where(and(scope, eq(t.conventions.status, 'pending')));

      const fresh = candidates.filter((c) => {
        const key = ruleKey(c.rule);
        const ev = evidenceKey(c.evidencePath, c.lineStart, c.lineEnd);
        if (!key || seenRules.has(key) || seenEvidence.has(ev)) return false;
        seenRules.add(key);
        seenEvidence.add(ev);
        return true;
      });
      if (fresh.length === 0) return 0;
      await tx.insert(t.conventions).values(
        fresh.map((c) => ({
          workspaceId,
          repoId,
          rule: c.rule,
          evidencePath: c.evidencePath,
          evidenceSnippet: c.evidenceSnippet,
          evidenceLineStart: c.lineStart,
          evidenceLineEnd: c.lineEnd,
          confidence: c.confidence,
          status: 'pending' as const,
          accepted: false,
        })),
      );
      return fresh.length;
    });
  }

  async getByIds(workspaceId: string, repoId: string, ids: string[]): Promise<ConventionRow[]> {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(t.conventions)
      .where(
        and(
          eq(t.conventions.workspaceId, workspaceId),
          eq(t.conventions.repoId, repoId),
          inArray(t.conventions.id, ids),
        ),
      );
  }

  /** Latest extraction run for the repo (any status), or undefined if never run. */
  async latestRun(workspaceId: string, repoId: string): Promise<JobRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.jobs)
      .where(
        and(
          eq(t.jobs.workspaceId, workspaceId),
          eq(t.jobs.kind, EXTRACT_JOB_KIND),
          sql`${t.jobs.payload}->>'repoId' = ${repoId}`,
        ),
      )
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row;
  }

  /** Merge run stats into the job's payload (shown as "N candidates · M files"). */
  async recordStats(jobId: string, stats: ExtractStats): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({ payload: sql`coalesce(${t.jobs.payload}, '{}'::jsonb) || ${JSON.stringify(stats)}::jsonb` })
      .where(eq(t.jobs.id, jobId));
  }
}
