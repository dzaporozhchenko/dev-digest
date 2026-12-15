import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { GENERATE_JOB_KIND } from './constants.js';

export type JobRow = typeof t.jobs.$inferSelect;

export interface AttemptRecord {
  outcome: 'replaced' | 'failed' | 'superseded';
  reason?: string;
}

/**
 * Brief data-access. Owns `pr_brief`; reads `jobs` rows of kind `brief.generate`
 * and merges the attempt outcome into their payload. Every query is workspace-scoped
 * (`pr_brief` has no workspace column, so it is reached through `pull_requests`).
 */
export class BriefRepository {
  constructor(private db: Db) {}

  async getBrief(workspaceId: string, prId: string): Promise<{ json: unknown } | undefined> {
    const [row] = await this.db
      .select({ json: t.prBrief.json })
      .from(t.prBrief)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prBrief.prId))
      .where(and(eq(t.prBrief.prId, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    return row;
  }

  private scope(workspaceId: string, prId: string) {
    return and(
      eq(t.jobs.workspaceId, workspaceId),
      eq(t.jobs.kind, GENERATE_JOB_KIND),
      sql`${t.jobs.payload}->>'prId' = ${prId}`,
    );
  }

  async latestJob(workspaceId: string, prId: string, db: Db = this.db): Promise<JobRow | undefined> {
    const [row] = await db
      .select()
      .from(t.jobs)
      .where(this.scope(workspaceId, prId))
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row;
  }

  /** Newest job that ended (done/failed), ignoring superseded no-ops. */
  async latestFinishedJob(workspaceId: string, prId: string): Promise<JobRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.jobs)
      .where(
        and(
          this.scope(workspaceId, prId),
          inArray(t.jobs.status, ['done', 'failed']),
          sql`coalesce(${t.jobs.payload}->>'outcome', '') <> 'superseded'`,
        ),
      )
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row;
  }

  async recordAttempt(workspaceId: string, jobId: string, attempt: AttemptRecord, db: Db = this.db): Promise<void> {
    await db
      .update(t.jobs)
      .set({ payload: sql`coalesce(${t.jobs.payload}, '{}'::jsonb) || ${JSON.stringify(attempt)}::jsonb` })
      .where(
        and(eq(t.jobs.id, jobId), eq(t.jobs.workspaceId, workspaceId), eq(t.jobs.kind, GENERATE_JOB_KIND)),
      );
  }

  /**
   * One transaction: only the newest job of the PR may write. Returns 'replaced',
   * or 'superseded' (not newest / PR gone). Any error rolls everything back.
   */
  async commitResult(
    workspaceId: string,
    prId: string,
    jobId: string,
    record: unknown,
  ): Promise<'replaced' | 'superseded'> {
    return this.db.transaction(async (tx) => {
      const db = tx as unknown as Db;
      const latest = await this.latestJob(workspaceId, prId, db);
      let written = false;
      if (!latest || latest.id === jobId) {
        const rows = await tx.execute(sql`
          INSERT INTO pr_brief (pr_id, json)
          SELECT p.id, ${JSON.stringify(record)}::jsonb
          FROM pull_requests p
          WHERE p.id = ${prId} AND p.workspace_id = ${workspaceId}
          ON CONFLICT (pr_id) DO UPDATE SET json = EXCLUDED.json
          RETURNING pr_id
        `);
        written = rows.length > 0;
      }
      const outcome = written ? 'replaced' : 'superseded';
      await this.recordAttempt(workspaceId, jobId, { outcome }, db);
      return outcome;
    });
  }
}
