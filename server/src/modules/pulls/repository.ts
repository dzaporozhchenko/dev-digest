import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { PrRef } from '@devdigest/shared';

/**
 * pulls data-access for read-only lookups. Persisted data only — never GitHub.
 * (The older routes in ./routes.ts still query the DB inline; they are untouched.)
 */

/** Find an already-imported PR by `owner/name` (case-insensitive) + number. Workspace-scoped. */
export async function findPullByRepoAndNumber(
  db: Db,
  workspaceId: string,
  fullName: string,
  number: number,
): Promise<PrRef | undefined> {
  const [row] = await db
    .select({
      id: t.pullRequests.id,
      repoId: t.pullRequests.repoId,
      repoFullName: t.repos.fullName,
      number: t.pullRequests.number,
      title: t.pullRequests.title,
      author: t.pullRequests.author,
      headSha: t.pullRequests.headSha,
    })
    .from(t.pullRequests)
    .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
    .where(
      and(
        eq(t.pullRequests.workspaceId, workspaceId),
        eq(t.repos.workspaceId, workspaceId),
        eq(t.pullRequests.number, number),
        sql`lower(${t.repos.fullName}) = lower(${fullName})`,
      ),
    )
    .limit(1);
  if (!row) return undefined;
  return {
    id: row.id,
    repo_id: row.repoId,
    repo_full_name: row.repoFullName,
    number: row.number,
    title: row.title,
    author: row.author,
    head_sha: row.headSha,
  };
}
