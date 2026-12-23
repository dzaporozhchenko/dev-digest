import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { EvalCaseRow, EvalRunRow, EvalRunResultRow } from '../../db/rows.js';

// List queries skip the two heavy snapshot jsonb columns.
const { configSnapshot: _c, casesSnapshot: _s, ...summaryCols } = getTableColumns(t.evalRuns);
export type EvalRunSummaryRow = Omit<EvalRunRow, 'configSnapshot' | 'casesSnapshot'> & { agentName: string };
const withName = { ...summaryCols, agentName: t.agents.name };

/** Persistence for eval cases / runs / results. Case & run reads are workspace-scoped;
 *  results are scoped through their run. */
export class EvalRepository {
  constructor(private db: Db) {}

  // ---- cases
  listCases(ws: string, agentId: string): Promise<EvalCaseRow[]> {
    return this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.agentId, agentId)))
      .orderBy(t.evalCases.createdAt, t.evalCases.name);
  }
  async getCase(ws: string, id: string): Promise<EvalCaseRow | undefined> {
    const [r] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)));
    return r;
  }
  async getCaseBySource(ws: string, findingId: string): Promise<EvalCaseRow | undefined> {
    const [r] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.sourceFindingId, findingId)));
    return r;
  }
  async getCaseByName(ws: string, agentId: string, name: string): Promise<EvalCaseRow | undefined> {
    const [r] = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.agentId, agentId), eq(t.evalCases.name, name)),
      );
    return r;
  }
  async insertCase(v: typeof t.evalCases.$inferInsert): Promise<EvalCaseRow> {
    const [r] = await this.db.insert(t.evalCases).values(v).returning();
    return r!;
  }
  async updateCase(
    ws: string,
    id: string,
    v: Partial<typeof t.evalCases.$inferInsert>,
  ): Promise<EvalCaseRow | undefined> {
    const [r] = await this.db
      .update(t.evalCases)
      .set({ ...v, updatedAt: new Date() })
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning();
    return r;
  }
  async deleteCase(ws: string, id: string): Promise<boolean> {
    const r = await this.db
      .delete(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning({ id: t.evalCases.id });
    return r.length > 0;
  }
  async caseCounts(ws: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ agentId: t.evalCases.agentId, n: sql<number>`count(*)::int` })
      .from(t.evalCases)
      .where(eq(t.evalCases.workspaceId, ws))
      .groupBy(t.evalCases.agentId);
    return new Map(rows.filter((r) => r.agentId).map((r) => [r.agentId!, Number(r.n)]));
  }

  // ---- runs
  async insertRun(v: typeof t.evalRuns.$inferInsert): Promise<EvalRunRow> {
    const [r] = await this.db.insert(t.evalRuns).values(v).returning();
    return r!;
  }
  async getRun(ws: string, id: string): Promise<EvalRunRow | undefined> {
    const [r] = await this.db
      .select()
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.id, id)));
    return r;
  }
  /** Worker-side read by id (the job payload carries only the run id). */
  async getRunById(id: string): Promise<EvalRunRow | undefined> {
    const [r] = await this.db.select().from(t.evalRuns).where(eq(t.evalRuns.id, id));
    return r;
  }
  async updateRun(id: string, v: Partial<typeof t.evalRuns.$inferInsert>): Promise<void> {
    await this.db.update(t.evalRuns).set(v).where(eq(t.evalRuns.id, id));
  }
  async activeRunId(ws: string, agentId: string): Promise<string | undefined> {
    const [r] = await this.db
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          eq(t.evalRuns.agentId, agentId),
          inArray(t.evalRuns.status, ['queued', 'running']),
        ),
      );
    return r?.id;
  }
  async progress(id: string, errored: boolean): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set(
        errored
          ? { casesErrored: sql`${t.evalRuns.casesErrored} + 1` }
          : { casesCompleted: sql`${t.evalRuns.casesCompleted} + 1` },
      )
      .where(eq(t.evalRuns.id, id));
  }
  listRuns(ws: string, agentId: string, limit = 50): Promise<EvalRunSummaryRow[]> {
    return this.db
      .select(withName)
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.agentId, agentId)))
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(limit);
  }
  recentRuns(ws: string, limit: number): Promise<EvalRunSummaryRow[]> {
    return this.db
      .select(withName)
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .where(eq(t.evalRuns.workspaceId, ws))
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(limit);
  }
  /** Latest done/partial run per agent. */
  latestFinished(ws: string): Promise<EvalRunSummaryRow[]> {
    return this.db
      .selectDistinctOn([t.evalRuns.agentId], withName)
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .where(and(eq(t.evalRuns.workspaceId, ws), inArray(t.evalRuns.status, ['done', 'partial'])))
      .orderBy(t.evalRuns.agentId, desc(t.evalRuns.startedAt));
  }
  /** Boot reaper (AC-22). */
  async reapStale(): Promise<number> {
    const r = await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', error: 'interrupted', finishedAt: new Date() })
      .where(inArray(t.evalRuns.status, ['queued', 'running']))
      .returning({ id: t.evalRuns.id });
    return r.length;
  }

  // ---- results (scoped through the run)
  async insertResult(v: typeof t.evalRunResults.$inferInsert): Promise<void> {
    await this.db.insert(t.evalRunResults).values(v);
  }
  async listResults(runId: string): Promise<EvalRunResultRow[]> {
    return this.db.select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, runId));
  }
  /** Newest finished (done/partial) result per case of an agent. */
  async lastResults(ws: string, agentId: string): Promise<Map<string, EvalRunResultRow>> {
    const rows = await this.db
      .select({ r: t.evalRunResults })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRuns.id, t.evalRunResults.runId))
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          eq(t.evalRuns.agentId, agentId),
          inArray(t.evalRuns.status, ['done', 'partial']),
        ),
      )
      .orderBy(desc(t.evalRuns.startedAt));
    const out = new Map<string, EvalRunResultRow>();
    for (const { r } of rows) if (!out.has(r.caseId)) out.set(r.caseId, r);
    return out;
  }
}
