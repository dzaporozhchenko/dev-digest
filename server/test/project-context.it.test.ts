import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  retries: 3,
   redisUrl: x,`;
const EMPTY_REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

/**
 * Project Context Folder: listing/preview routes over a checkout, attaching
 * docs to agents/skills (validation, persistence, versioning) and the review
 * run injecting them into the prompt + trace.
 */
d('project context folder (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let clone: string;
  let outside: string;
  let repoId: string;
  let noCloneRepoId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;

    clone = await mkdtemp(join(tmpdir(), 'pc-it-clone-'));
    outside = await mkdtemp(join(tmpdir(), 'pc-it-out-'));
    await mkdir(join(clone, 'docs'), { recursive: true });
    await mkdir(join(clone, 'specs'), { recursive: true });
    await mkdir(join(clone, 'node_modules/p/docs'), { recursive: true });
    await writeFile(join(clone, 'docs/architecture.md'), '# Architecture\nLayers must not import upward.');
    await writeFile(join(clone, 'specs/api.md'), '# API\nAll routes validate input.');
    await writeFile(join(clone, 'README.md'), 'root readme');
    await writeFile(join(clone, 'node_modules/p/docs/x.md'), 'dep');
    await writeFile(join(outside, 'secret.md'), 'TOP SECRET');
    await symlink(join(outside, 'secret.md'), join(clone, 'docs/evil.md'));

    const db = pg.handle.db;
    const [r1] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'pc-repo', fullName: 'acme/pc-repo', clonePath: clone })
      .returning();
    repoId = r1!.id;
    const [r2] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'pc-noclone', fullName: 'acme/pc-noclone' })
      .returning();
    noCloneRepoId = r2!.id;
  });
  afterAll(async () => {
    await pg?.stop();
    await rm(clone, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  function makeApp(llm = new MockLLMProvider('openai', { structured: EMPTY_REVIEW })) {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: DIFF }), llm: { openai: llm } },
    });
  }

  const newAgent = async (app: Awaited<ReturnType<typeof makeApp>>, name: string) =>
    (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review.' },
      })
    ).json();

  it('GET /repos/:id/context-docs lists matching docs (sorted, no symlink, no node_modules)', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ cloned: true, truncated: false });
    expect(body.globs).toEqual(['**/{specs,docs,insights}/**/*.md']);
    expect(body.docs.map((x: { path: string }) => x.path)).toEqual(['docs/architecture.md', 'specs/api.md']);
    expect(body.docs[0]).toMatchObject({ name: 'architecture.md', dir: 'docs/', type: 'docs' });
    expect(body.docs[0].tokens).toBeGreaterThan(0);
    expect(body.docs[0].size).toBeGreaterThan(0);
    await app.close();
  });

  it('a repo without a checkout lists nothing; an unknown repo is 404', async () => {
    const app = await makeApp();
    const none = await app.inject({ method: 'GET', url: `/repos/${noCloneRepoId}/context-docs` });
    expect(none.json()).toMatchObject({ cloned: false, docs: [] });
    const unknown = await app.inject({
      method: 'GET',
      url: '/repos/00000000-0000-0000-0000-000000000000/context-docs',
    });
    expect(unknown.statusCode).toBe(404);
    await app.close();
  });

  it('GET content: returns the text; bad path → 422; missing → 404; symlink escape → 404', async () => {
    const app = await makeApp();
    const q = (p: string) =>
      app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs/content?path=${encodeURIComponent(p)}` });
    const ok = await q('docs/architecture.md');
    expect(ok.statusCode).toBe(200);
    expect(ok.json().content).toContain('Layers must not import upward.');
    expect(ok.json()).toMatchObject({ path: 'docs/architecture.md', type: 'docs' });

    for (const bad of ['../etc/x.md', '/etc/x.md', 'docs/a.txt', 'README.md', 'docs/.git/x.md']) {
      expect((await q(bad)).statusCode, bad).toBe(422);
    }
    expect((await q('docs/missing.md')).statusCode).toBe(404);
    expect((await q('docs/evil.md')).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/repos/${repoId}/context-docs/content` })).statusCode).toBe(422);
    const noClone = await app.inject({
      method: 'GET',
      url: `/repos/${noCloneRepoId}/context-docs/content?path=docs/a.md`,
    });
    expect(noClone.statusCode).toBe(404);
    await app.close();
  });

  it('PUT /agents/:id context_docs persists, is returned, bumps the version and is snapshotted', async () => {
    const app = await makeApp();
    const agent = await newAgent(app, 'Ctx Agent');
    expect(agent.context_docs).toEqual([]);

    const put = await app.inject({
      method: 'PUT',
      url: `/agents/${agent.id}`,
      payload: { context_docs: ['docs/architecture.md', 'specs/api.md'] },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().context_docs).toEqual(['docs/architecture.md', 'specs/api.md']);
    expect(put.json().version).toBe(agent.version + 1);

    const got = (await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json();
    expect(got.context_docs).toEqual(['docs/architecture.md', 'specs/api.md']);

    const versions = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/versions` })).json();
    expect(versions[0].config.context_docs).toEqual(['docs/architecture.md', 'specs/api.md']);

    // resending the same list is not a config change
    const same = await app.inject({
      method: 'PUT',
      url: `/agents/${agent.id}`,
      payload: { context_docs: ['docs/architecture.md', 'specs/api.md'] },
    });
    expect(same.json().version).toBe(put.json().version);
    // clearing is a change
    const cleared = await app.inject({ method: 'PUT', url: `/agents/${agent.id}`, payload: { context_docs: [] } });
    expect(cleared.json().context_docs).toEqual([]);
    expect(cleared.json().version).toBe(put.json().version + 1);
    await app.close();
  });

  it('invalid context_docs on an agent or skill → 422 and nothing is stored', async () => {
    const app = await makeApp();
    const agent = await newAgent(app, 'Ctx Agent Invalid');
    const skill = (
      await app.inject({
        method: 'POST',
        url: '/skills',
        payload: { name: 'ctx-invalid', description: 'd', type: 'rubric', body: '# b' },
      })
    ).json();
    const bads = [['../x.md'], ['x.txt'], ['/abs/x.md'], ['docs/a.md', 'docs/a.md'], ['']];
    for (const context_docs of bads) {
      for (const url of [`/agents/${agent.id}`, `/skills/${skill.id}`]) {
        const res = await app.inject({ method: 'PUT', url, payload: { context_docs } });
        expect(res.statusCode, `${url} ${JSON.stringify(context_docs)}`).toBe(422);
      }
    }
    expect((await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json().context_docs).toEqual([]);
    await app.close();
  });

  it('PUT /skills/:id context_docs persists and is returned', async () => {
    const app = await makeApp();
    const skill = (
      await app.inject({
        method: 'POST',
        url: '/skills',
        payload: { name: 'ctx-skill', description: 'd', type: 'rubric', body: '# b' },
      })
    ).json();
    const put = await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { context_docs: ['specs/api.md'] },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().context_docs).toEqual(['specs/api.md']);
    const list = (await app.inject({ method: 'GET', url: '/skills' })).json();
    expect(list.find((s: { id: string }) => s.id === skill.id).context_docs).toEqual(['specs/api.md']);
    await app.close();
  });

  it('review run: attached docs (agent first, then skill, deduped) reach the prompt and the trace', async () => {
    const llm = new MockLLMProvider('openai', { structured: EMPTY_REVIEW });
    const app = await makeApp(llm);
    const db = pg.handle.db;
    const agent = await newAgent(app, 'Ctx Run Agent');
    await app.inject({
      method: 'PUT',
      url: `/agents/${agent.id}`,
      payload: { context_docs: ['docs/architecture.md', 'docs/missing.md'] },
    });
    const skill = (
      await app.inject({
        method: 'POST',
        url: '/skills',
        payload: { name: 'ctx-run-skill', description: 'd', type: 'rubric', body: '# rule' },
      })
    ).json();
    await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { context_docs: ['docs/architecture.md', 'specs/api.md'] },
    });
    await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skills: [{ skill_id: skill.id, enabled: true }] },
    });

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `pc-run-${seq++}`, fullName: `acme/pc-run-${seq}`, clonePath: clone })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 9,
        title: 'Retries',
        author: 'dev',
        branch: 'feat/r',
        base: 'main',
        headSha: 'abc123',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/config.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  retries: 3,\n   redisUrl: x,',
    });

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId: agent.id } });
    expect(res.statusCode).toBe(200);
    await waitForPrRuns(db, pr!.id, { expected: 1, timeoutMs: 60_000 });
    const trace = (await app.inject({ method: 'GET', url: `/runs/${res.json().runs[0].run_id}/trace` })).json();

    expect(trace.specs_read).toEqual(['docs/architecture.md', 'specs/api.md']);
    expect(trace.prompt_assembly.specs_meta).toMatchObject([
      { path: 'docs/architecture.md', type: 'docs', via: 'agent' },
      { path: 'specs/api.md', type: 'specs', via: 'skill:ctx-run-skill' },
    ]);
    const user = trace.prompt_assembly.user as string;
    expect(user).toContain('## Project context');
    expect(user).toContain('<untrusted source="docs/architecture.md">');
    expect(user).toContain('Layers must not import upward.');
    expect(user).toContain('<untrusted source="specs/api.md">');
    expect(user).not.toContain('docs/missing.md">');
    expect(trace.log.map((l: { msg: string }) => l.msg).join('\n')).toContain(
      'docs/missing.md (not found in this repo)',
    );
    // the same text reached the model
    const sent = JSON.stringify(llm.calls.filter((c) => c.method === 'completeStructured').map((c) => c.req));
    expect(sent).toContain('<untrusted source=\\"docs/architecture.md\\">');
    await app.close();
  }, 90_000);
});
