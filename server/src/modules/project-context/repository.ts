import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Project Context data-access. The feature owns no table of its own — the
 * attachments live on `agents.context_docs` / `skills.context_docs` (written by
 * those modules). Here we only resolve the repo whose checkout is scanned.
 */
export class ProjectContextRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string) {
    const [row] = await this.db
      .select({ id: t.repos.id, fullName: t.repos.fullName, clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }
}
