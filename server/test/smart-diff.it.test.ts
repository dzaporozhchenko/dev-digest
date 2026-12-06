import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { SmartDiff } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const FILES = ['pnpm-lock.yaml', 'src/a.ts', 'src/a.test.ts', 'README.md', 'tsconfig.json'];

d('smart-diff route (Testcontainers pg)', () => {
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
    const name = `smart-diff-${seq++}`;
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
        title: 'Smart diff',
        author: 'a',
        branch: 'feat/x',
        base: 'main',
        headSha: 'abc',
        additions: 5,
        deletions: 2,
        filesCount: FILES.length,
        status: 'needs_review',
      })
      .returning();
    await pg.handle.db
      .insert(t.prFiles)
      .values(FILES.map((path) => ({ prId: pr!.id, path, additions: 1, deletions: path === 'src/a.ts' ? 2 : 0 })));
    return pr!;
  }

  async function insertReview(prId: string, agentId: string, createdAt: Date, lines: number[], file = 'src/a.ts') {
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId, kind: 'review', createdAt })
      .returning();
    if (lines.length) {
      await pg.handle.db.insert(t.findings).values(
        lines.map((startLine) => ({
          reviewId: review!.id,
          file,
          startLine,
          endLine: startLine,
          severity: 'WARNING',
          category: 'bug',
          title: 't',
          rationale: 'r',
          confidence: 0.9,
        })),
      );
    }
  }

  async function appWith() {
    const llm = new MockLLMProvider('openai');
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { llm: { openrouter: llm } } });
    apps.push(app);
    return { app, llm };
  }

  it('groups files by role before any review, with zero model calls', async () => {
    const pr = await setupPr();
    const { app, llm } = await appWith();
    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = SmartDiff.parse(res.json());
    expect(body.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const paths = Object.fromEntries(body.groups.map((g) => [g.role, g.files.map((f) => f.path)]));
    expect(paths.boilerplate).toEqual(['pnpm-lock.yaml']);
    expect(paths.core).toEqual(['src/a.ts']);
    expect(paths.tests).toEqual(['src/a.test.ts']);
    expect(paths.wiring).toEqual(['tsconfig.json']);
    expect(paths.docs).toEqual(['README.md']);
    expect(body.groups.flatMap((g) => g.files).every((f) => f.finding_lines.length === 0)).toBe(true);
    expect(body.split_suggestion).toEqual({ too_big: false, total_lines: 7, proposed_splits: [] });
    expect(llm.calls.length).toBe(0);
  });

  it('finding_lines come only from the latest review of each agent', async () => {
    const pr = await setupPr();
    const agentA = randomUUID();
    const agentB = randomUUID();
    await insertReview(pr.id, agentA, new Date('2026-01-01T00:00:00Z'), [3, 4]); // superseded
    await insertReview(pr.id, agentA, new Date('2026-01-02T00:00:00Z'), [10, 20, 10]);
    await insertReview(pr.id, agentB, new Date('2026-01-01T12:00:00Z'), [5]);
    const { app, llm } = await appWith();
    const body = SmartDiff.parse((await app.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` })).json());
    const core = body.groups.find((g) => g.role === 'core')!;
    expect(core.files[0]!.finding_lines).toEqual([5, 10, 20]);
    expect(llm.calls.length).toBe(0);
  });

  it('tenancy: a PR of another workspace is a 404', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const pr = await setupPr(other!.id);
    const { app } = await appWith();
    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(404);
  });
});
