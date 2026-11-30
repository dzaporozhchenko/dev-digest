import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { PrIntentRow } from './helpers.js';

/** Values written by one derivation (everything except the PR key). */
export type IntentWrite = Omit<PrIntentRow, 'prId'>;

/**
 * Data access for the derived PR intent. Owns `pr_intent`. The table has no
 * `workspace_id`, so every read/write is scoped by joining `pull_requests`
 * (which carries it) — a PR of another workspace is simply not found.
 */
export class IntentRepository {
  constructor(private db: Db) {}

  async get(workspaceId: string, prId: string): Promise<PrIntentRow | undefined> {
    const [row] = await this.db
      .select({ intent: t.prIntent })
      .from(t.prIntent)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prIntent.prId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row?.intent;
  }

  /** Insert/replace the PR's intent. Returns false when the PR is not in the workspace. */
  async upsert(workspaceId: string, prId: string, values: IntentWrite): Promise<boolean> {
    const [pull] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!pull) return false;
    await this.db
      .insert(t.prIntent)
      .values({ prId, ...values })
      .onConflictDoUpdate({ target: t.prIntent.prId, set: values });
    return true;
  }

  /** Commit messages of the PR (oldest first), workspace-scoped via the PR. */
  async commitMessages(workspaceId: string, prId: string): Promise<string[]> {
    const rows = await this.db
      .select({ message: t.prCommits.message })
      .from(t.prCommits)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prCommits.prId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)))
      .orderBy(asc(t.prCommits.committedAt));
    return rows.map((r) => r.message);
  }
}
