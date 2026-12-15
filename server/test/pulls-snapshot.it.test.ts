import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('PR detail refresh snapshot (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function addPr(name: string) {
    const db = pg.handle.db;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'x',
        author: 'dev',
        branch: 'f',
        base: 'main',
        headSha: 'oldsha',
      })
      .returning();
    await db.insert(t.prFiles).values({ prId: pr!.id, path: 'old.ts', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+a' });
    return pr!;
  }

  const appWith = (files: { path: string; additions: number; deletions: number; patch: string }[]) =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        github: new MockGitHubClient({ detail: { head_sha: 'newsha', files } }),
      },
    });

  it('writes the new head SHA together with the new files', async () => {
    const pr = await addPr('snap-ok');
    const a = await appWith([{ path: 'new.ts', additions: 2, deletions: 1, patch: '@@ -1 +1,2 @@\n+b' }]);
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}` });
    expect(res.statusCode).toBe(200);
    const [row] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, pr.id));
    expect(row!.headSha).toBe('newsha');
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, pr.id));
    expect(files.map((f) => f.path)).toEqual(['new.ts']);
    await a.close();
  });

  it('rolls everything back when the file insert fails', async () => {
    const pr = await addPr('snap-fail');
    // NUL byte is rejected by Postgres text columns -> insert throws mid-transaction
    const a = await appWith([{ path: 'bad\u0000.ts', additions: 1, deletions: 0, patch: '' }]);
    await a.inject({ method: 'GET', url: `/pulls/${pr.id}` });
    const [row] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, pr.id));
    expect(row!.headSha).toBe('oldsha');
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, pr.id));
    expect(files.map((f) => f.path)).toEqual(['old.ts']);
    await a.close();
  });

  it('getPullSnapshot returns pull and files together, workspace-scoped', async () => {
    const pr = await addPr('snap-read');
    const a = await appWith([]);
    const snap = await a.container.reviewRepo.getPullSnapshot(workspaceId, pr.id);
    expect(snap?.pull.headSha).toBe('oldsha');
    expect(snap?.files.map((f) => f.path)).toEqual(['old.ts']);
    expect(await a.container.reviewRepo.getPullSnapshot('00000000-0000-0000-0000-000000000000', pr.id)).toBeUndefined();
    await a.close();
  });
});
