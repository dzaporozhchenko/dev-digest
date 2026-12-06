import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { PrRef } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('GET /pulls/lookup (Testcontainers pg)', () => {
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

  const app = () =>
    buildApp({ config: config(), db: pg.handle.db, overrides: { embedder: new MockEmbedder() } });

  async function addPr(ws: string, fullName: string, number: number) {
    const [owner, name] = fullName.split('/') as [string, string];
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner, name, fullName })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number,
        title: 'Lookup me',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: 'deadbeef',
      })
      .returning();
    return { repo: repo!, pr: pr! };
  }

  it('returns a PrRef for an imported PR, matching full_name case-insensitively', async () => {
    const { pr, repo } = await addPr(workspaceId, 'Acme/Lookup-One', 7);
    const a = await app();
    const res = await a.inject({ method: 'GET', url: '/pulls/lookup?repo=acme/lookup-one&number=7' });
    expect(res.statusCode).toBe(200);
    const body = PrRef.parse(res.json());
    expect(body).toMatchObject({
      id: pr.id,
      repo_id: repo.id,
      repo_full_name: 'Acme/Lookup-One',
      number: 7,
      title: 'Lookup me',
      head_sha: 'deadbeef',
    });
    await a.close();
  });

  it('404 for a PR that was never imported (no GitHub call)', async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: '/pulls/lookup?repo=acme/never-imported&number=1' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
    await a.close();
  });

  it('404 for a PR in another workspace', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-lookup' }).returning();
    await addPr(other!.id, 'foreign/secret-repo', 3);
    const a = await app();
    const res = await a.inject({ method: 'GET', url: '/pulls/lookup?repo=foreign/secret-repo&number=3' });
    expect(res.statusCode).toBe(404);
    await a.close();
  });

  it('422 for a malformed repo', async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: '/pulls/lookup?repo=bad&number=1' });
    expect(res.statusCode).toBe(422);
    await a.close();
  });
});
