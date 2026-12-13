import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { GENERATE_JOB_KIND } from './constants.js';

export type JobRow = typeof t.jobs.$inferSelect;

export type AttemptOutcome = 'replaced' | 'skeleton_kept_previous' | 'superseded';

export interface AttemptRecord {
  outcome: AttemptOutcome;
  reasons?: string[];
}

/** Postgres foreign-key violation (the repo vanished under a late write). */
export function isForeignKeyViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 3 && e && typeof e === 'object'; i++) {
    if ((e as { code?: unknown }).code === '23503') return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Onboarding data-access. Owns `onboarding`; reads the `jobs` rows of kind
 * `onboarding.generate` and merges the attempt outcome into their payload.
 * Every query is workspace-scoped (the `onboarding` table has no workspace
 * column, so it is reached through `repos`).
 */
export class OnboardingRepository {
  constructor(private db: Db) {}

  async getTour(
    workspaceId: string,
    repoId: string,
  ): Promise<{ json: unknown; generatedAt: Date } | undefined> {
    const [row] = await this.db
      .select({ json: t.onboarding.json, generatedAt: t.onboarding.generatedAt })
      .from(t.onboarding)
      .innerJoin(t.repos, eq(t.repos.id, t.onboarding.repoId))
      .where(and(eq(t.onboarding.repoId, repoId), eq(t.repos.workspaceId, workspaceId)));
    return row;
  }

  /**
   * Insert or replace the repo's tour. Returns false (no-op) when the repo is not
   * in the workspace any more — either filtered by the EXISTS clause or removed
   * between that check and the insert (FK violation).
   */
  async upsertTour(workspaceId: string, repoId: string, json: unknown, at: Date): Promise<boolean> {
    try {
      const rows = await this.db.execute(sql`
        INSERT INTO onboarding (repo_id, json, generated_at)
        SELECT r.id, ${JSON.stringify(json)}::jsonb, ${at.toISOString()}::timestamptz
        FROM repos r
        WHERE r.id = ${repoId} AND r.workspace_id = ${workspaceId}
        ON CONFLICT (repo_id) DO UPDATE
          SET json = EXCLUDED.json, generated_at = EXCLUDED.generated_at
        RETURNING repo_id
      `);
      return rows.length > 0;
    } catch (err) {
      if (isForeignKeyViolation(err)) return false;
      throw err;
    }
  }

  private scope(workspaceId: string, repoId: string) {
    return and(
      eq(t.jobs.workspaceId, workspaceId),
      eq(t.jobs.kind, GENERATE_JOB_KIND),
      sql`${t.jobs.payload}->>'repoId' = ${repoId}`,
    );
  }

  /** Newest generate job for the repo (any status). */
  async latestJob(workspaceId: string, repoId: string): Promise<JobRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.jobs)
      .where(this.scope(workspaceId, repoId))
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row;
  }

  /** Newest job that ended (done/failed), ignoring superseded no-ops. */
  async latestFinishedJob(workspaceId: string, repoId: string): Promise<JobRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.jobs)
      .where(
        and(
          this.scope(workspaceId, repoId),
          inArray(t.jobs.status, ['done', 'failed']),
          sql`coalesce(${t.jobs.payload}->>'outcome', '') <> 'superseded'`,
        ),
      )
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row;
  }

  /** Merge the attempt outcome into the job's payload. */
  async recordAttempt(workspaceId: string, jobId: string, attempt: AttemptRecord): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({
        payload: sql`coalesce(${t.jobs.payload}, '{}'::jsonb) || ${JSON.stringify(attempt)}::jsonb`,
      })
      .where(
        and(
          eq(t.jobs.id, jobId),
          eq(t.jobs.workspaceId, workspaceId),
          eq(t.jobs.kind, GENERATE_JOB_KIND),
        ),
      );
  }
}
