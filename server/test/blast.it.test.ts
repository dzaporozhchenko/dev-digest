import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { BlastRadiusResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import type { BlastResult, IndexState } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const RESULT: BlastResult = {
  changedSymbols: [{ file: 'src/a.ts', name: 'helper', kind: 'function' }],
  callers: [
    { file: 'src/b.ts', symbol: 'handler', viaSymbol: 'helper', line: 12, rank: 0.8 },
    { file: 'src/c.ts', symbol: 'job', viaSymbol: 'helper', line: 5, rank: 0.4 },
  ],
  impactedEndpoints: ['GET /things'],
  factsByFile: {
    'src/b.ts': { endpoints: ['GET /things'], crons: [] },
    'src/c.ts': { endpoints: [], crons: ['0 * * * *'] },
  },
  degraded: false,
};

function fakeIntel(state: Partial<IndexState> = {}, result: BlastResult = RESULT): RepoIntel {
  return {
    getBlastRadius: async () => result,
    getIndexState: async (repoId: string) => ({
      repoId,
      status: 'full',
      filesIndexed: 3,
      filesSkipped: 0,
      durationMs: 1,
      lastIndexedSha: 'indexsha',
      indexerVersion: 2,
      updatedAt: new Date(0),
      ...state,
    }),
  } as unknown as RepoIntel;
}

d('blast route (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  let seq = 0;
  async function setupPr(ws = workspaceId) {
    const name = `blast-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 1,
        title: 'Blast',
        author: 'a',
        branch: 'feat/x',
        base: 'main',
        headSha: 'headsha',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({ prId: pr!.id, path: 'src/a.ts', additions: 1, deletions: 0 });
    return { pr: pr!, repo: repo! };
  }

  async function appWith(intel: RepoIntel) {
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { repoIntel: intel } });
    apps.push(app);
    return app;
  }

  it('returns a contract-valid blast map', async () => {
    const { pr, repo } = await setupPr();
    const app = await appWith(fakeIntel());
    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });
    expect(res.statusCode).toBe(200);
    const body = BlastRadiusResponse.parse(res.json());
    expect(body.repo_id).toBe(repo.id);
    expect(body.repo_full_name).toBe(repo.fullName);
    expect(body.link_sha).toBe('indexsha');
    expect(body.degraded).toBe(false);
    expect(body.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/b.ts', 'src/c.ts']);
    expect(body.stats).toEqual({ symbols: 1, callers: 2, endpoints: 1, crons: 1 });
  });

  it('passes degraded + reason through', async () => {
    const { pr } = await setupPr();
    const app = await appWith(fakeIntel({ status: 'partial' }));
    const body = BlastRadiusResponse.parse(
      (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` })).json(),
    );
    expect(body).toMatchObject({ degraded: true, reason: 'index_partial' });
  });

  it('404 for an unknown PR', async () => {
    const app = await appWith(fakeIntel());
    const res = await app.inject({ method: 'GET', url: `/pulls/${randomUUID()}/blast` });
    expect(res.statusCode).toBe(404);
  });

  it('tenancy: a PR of another workspace is a 404', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws-blast' }).returning();
    const { pr } = await setupPr(other!.id);
    const app = await appWith(fakeIntel());
    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });
    expect(res.statusCode).toBe(404);
  });
});
