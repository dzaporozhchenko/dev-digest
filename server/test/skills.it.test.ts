import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { zipSync, strToU8 } from 'fflate';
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

const skillBody = (name: string) => ({
  name,
  description: `Flag things ${name} cares about.`,
  type: 'rubric' as const,
  body: `# ${name}\n\nRule body for ${name}.`,
});

/**
 * Skills feature end to end: Skills CRUD + versioning, import preview (no
 * persistence), agent links (order / per-agent toggle / tenancy / version bump),
 * and the review run — only skills enabled both per agent and globally reach the
 * prompt, in tab order, with per-skill tokens in the trace.
 */
d('skills (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db
      .select()
      .from(t.workspaces)
      .where(eq(t.workspaces.name, 'default'));
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openai: new MockLLMProvider('openai', { structured: EMPTY_REVIEW }) },
      },
    });
  }

  it('seed links the built-in skills to both skill-driven agents', async () => {
    const app = await makeApp();
    const agents = (await app.inject({ method: 'GET', url: '/agents' })).json();
    const tq = agents.find((a: { name: string }) => a.name === 'Test Quality Reviewer');
    const api = agents.find((a: { name: string }) => a.name === 'API Contract Reviewer');
    expect(tq.skill_count).toBe(4);
    expect(api.skill_count).toBe(2);
    const links = (await app.inject({ method: 'GET', url: `/agents/${tq.id}/skills` })).json();
    expect(links.map((l: { name: string }) => l.name)).toEqual([
      'branch-coverage-check',
      'corner-case-hunter',
      'over-mocking-smell',
      'flaky-test-patterns',
    ]);
    await app.close();
  });

  it('CRUD: create, edit (body change bumps version), duplicate name → 422, delete', async () => {
    const app = await makeApp();
    const created = await app.inject({ method: 'POST', url: '/skills', payload: skillBody('crud-skill') });
    expect(created.statusCode).toBe(201);
    const skill = created.json();
    expect(skill).toMatchObject({ name: 'crud-skill', source: 'manual', enabled: true, version: 1, agent_count: 0 });

    const dup = await app.inject({ method: 'POST', url: '/skills', payload: skillBody('crud-skill') });
    expect(dup.statusCode).toBe(422);

    const bad = await app.inject({ method: 'POST', url: '/skills', payload: { ...skillBody('x'), name: 'Not Kebab' } });
    expect(bad.statusCode).toBe(422);

    const meta = (
      await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { description: 'New directive.' } })
    ).json();
    expect(meta.version).toBe(1);
    const edited = (
      await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: '# new body' } })
    ).json();
    expect(edited.version).toBe(2);
    const versions = await pg.handle.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skill.id));
    expect(versions.map((v) => v.version).sort()).toEqual([1, 2]);

    const toggled = (
      await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { enabled: false } })
    ).json();
    expect(toggled.enabled).toBe(false);

    expect((await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).statusCode).toBe(404);
    await app.close();
  });

  it('import preview parses a zip, lists the script as ignored, and stores nothing', async () => {
    const app = await makeApp();
    const before = (await pg.handle.db.select().from(t.skills)).length;
    const data = zipSync({
      'imp/SKILL.md': strToU8('---\nname: imported-one\ndescription: Do X.\n---\n# Body'),
      'imp/scripts/run.sh': strToU8('echo pwned'),
    });
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'imp.zip', content_base64: Buffer.from(data).toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'imported-one',
      source_file: 'imp/SKILL.md',
      ignored_files: ['imp/scripts/run.sh'],
    });
    expect((await pg.handle.db.select().from(t.skills)).length).toBe(before);

    // confirming = a normal create with the import source
    const saved = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: 'imported-one', description: 'Do X.', type: 'custom', body: '# Body', source: 'imported_file' },
    });
    expect(saved.json().source).toBe('imported_file');

    // re-previewing now warns about the existing name
    const again = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'imp.zip', content_base64: Buffer.from(data).toString('base64') },
    });
    expect(again.json().warnings.join(' ')).toMatch(/already exists/);
    await app.close();
  });

  it('agent links: ordered set with per-agent toggle, tenancy check, version bump, unlink', async () => {
    const app = await makeApp();
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Link Agent', provider: 'openai', model: 'gpt-4.1', system_prompt: 'p' },
      })
    ).json();
    const a = (await app.inject({ method: 'POST', url: '/skills', payload: skillBody('link-a') })).json();
    const b = (await app.inject({ method: 'POST', url: '/skills', payload: skillBody('link-b') })).json();

    const set = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skills: [{ skill_id: b.id, enabled: true }, { skill_id: a.id, enabled: false }] },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json().map((l: { name: string; enabled: boolean; order: number }) => [l.name, l.enabled, l.order])).toEqual([
      ['link-b', true, 0],
      ['link-a', false, 1],
    ]);
    const afterSet = (await app.inject({ method: 'GET', url: `/agents/${agent.id}` })).json();
    expect(afterSet.version).toBe(2);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/agents/${agent.id}/skills/${a.id}`,
      payload: { enabled: true },
    });
    expect(patched.json().every((l: { enabled: boolean }) => l.enabled)).toBe(true);

    // a skill from another workspace cannot be linked
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: other!.id, name: 'foreign', description: 'd', type: 'custom', source: 'manual', body: 'b' })
      .returning();
    const cross = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [foreign!.id] },
    });
    expect(cross.statusCode).toBe(404);

    const dupe = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [a.id, a.id] },
    });
    expect(dupe.statusCode).toBe(422);

    const unlinked = await app.inject({ method: 'DELETE', url: `/agents/${agent.id}/skills/${b.id}` });
    expect(unlinked.json().map((l: { name: string }) => l.name)).toEqual(['link-a']);
    await app.close();
  });

  it('skill link endpoints answer 404 for an unknown agent', async () => {
    const app = await makeApp();
    const skill = (await app.inject({ method: 'POST', url: '/skills', payload: skillBody('orphan-link') })).json();
    const missing = '00000000-0000-4000-8000-000000000000';
    const calls = [
      { method: 'GET' as const, url: `/agents/${missing}/skills` },
      { method: 'POST' as const, url: `/agents/${missing}/skills`, payload: { skill_ids: [skill.id] } },
      { method: 'POST' as const, url: `/agents/${missing}/skills`, payload: { skill_id: skill.id } },
      { method: 'PATCH' as const, url: `/agents/${missing}/skills/${skill.id}`, payload: { enabled: false } },
      { method: 'DELETE' as const, url: `/agents/${missing}/skills/${skill.id}` },
    ];
    for (const call of calls) {
      const res = await app.inject(call);
      expect(res.statusCode, `${call.method} ${call.url}`).toBe(404);
    }
    await app.close();
  });

  it('review run: only skills enabled per agent AND globally reach the prompt, in order, with tokens in the trace', async () => {
    const app = await makeApp();
    const db = pg.handle.db;
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Skilled Agent', provider: 'openai', model: 'gpt-4.1', system_prompt: 'p' },
      })
    ).json();
    const mk = async (n: string) =>
      (await app.inject({ method: 'POST', url: '/skills', payload: skillBody(n) })).json();
    const first = await mk('run-first');
    const second = await mk('run-second');
    const offForAgent = await mk('run-off-for-agent');
    const offGlobally = await mk('run-off-globally');
    await app.inject({ method: 'PUT', url: `/skills/${offGlobally.id}`, payload: { enabled: false } });
    await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: {
        skills: [
          { skill_id: second.id, enabled: true },
          { skill_id: offForAgent.id, enabled: false },
          { skill_id: offGlobally.id, enabled: true },
          { skill_id: first.id, enabled: true },
        ],
      },
    });

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'skills-repo', fullName: 'acme/skills-repo' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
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
    await waitForPrRuns(db, pr!.id, { expected: 1 });
    const runId = res.json().runs[0].run_id;
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();

    const pa = trace.prompt_assembly;
    expect(pa.skills_meta.map((m: { name: string }) => m.name)).toEqual(['run-second', 'run-first']);
    expect(pa.skills_meta.every((m: { tokens: number }) => m.tokens > 0)).toBe(true);
    expect(pa.skills.indexOf('### Skill: run-second')).toBeLessThan(pa.skills.indexOf('### Skill: run-first'));
    expect(pa.skills).not.toContain('run-off-for-agent');
    expect(pa.skills).not.toContain('run-off-globally');
    expect(pa.user).toContain('## Skills / rules');
    expect(trace.log.some((l: { msg: string }) => /^Loaded 2 skill\(s\) \(\d[\d,]* tokens\)/.test(l.msg))).toBe(true);

    // with every skill off for the agent, the block disappears entirely
    await app.inject({ method: 'POST', url: `/agents/${agent.id}/skills`, payload: { skills: [] } });
    await db.delete(t.agentRuns).where(eq(t.agentRuns.prId, pr!.id));
    const res2 = await app.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(db, pr!.id, { expected: 1 });
    const trace2 = (
      await app.inject({ method: 'GET', url: `/runs/${res2.json().runs[0].run_id}/trace` })
    ).json();
    expect(trace2.prompt_assembly.skills).toBeNull();
    expect(trace2.prompt_assembly.skills_meta).toBeNull();
    expect(trace2.prompt_assembly.user).not.toContain('## Skills / rules');
    await app.close();
  });
});
