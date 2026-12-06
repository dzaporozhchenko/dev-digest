import { describe, expect, it } from 'vitest';
import { createApiClient } from '../src/api-client.ts';
import { ToolError } from '../src/errors.ts';
import {
  assertAgentSelector,
  assertPrRef,
  assertRepoRef,
  resolveAgentTargets,
  resolvePr,
  resolveRepo,
} from '../src/resolve.ts';
import { agentFixture, fakeFetch, ID } from './helpers.ts';

const mk = (routes: Parameters<typeof fakeFetch>[0]) => {
  const f = fakeFetch(routes);
  return { api: createApiClient({ baseUrl: 'http://127.0.0.1:3001', fetch: f.fetch, timeoutMs: 1000 }), calls: f.calls };
};

describe('exactly-one rules', () => {
  it('PR ref', () => {
    expect(() => assertPrRef({ pr_id: ID.pr })).not.toThrow();
    expect(() => assertPrRef({ repo: 'a/b', pr_number: 1 })).not.toThrow();
    expect(() => assertPrRef({})).toThrow(ToolError);
    expect(() => assertPrRef({ pr_id: ID.pr, repo: 'a/b', pr_number: 1 })).toThrow(/not both/);
    expect(() => assertPrRef({ repo: 'a/b' })).toThrow(/repo requires pr_number/);
    expect(() => assertPrRef({ pr_number: 3 })).toThrow(/pr_number requires repo/);
  });

  it('repo ref', () => {
    expect(() => assertRepoRef({ repo: 'a/b' })).not.toThrow();
    expect(() => assertRepoRef({})).toThrow(ToolError);
    expect(() => assertRepoRef({ repo: 'a/b', repo_id: ID.repo })).toThrow(/not both/);
  });

  it('agent selector', () => {
    expect(() => assertAgentSelector({ all: true })).not.toThrow();
    expect(() => assertAgentSelector({ agent_id: ID.agent })).not.toThrow();
    expect(() => assertAgentSelector({})).toThrow(ToolError);
    expect(() => assertAgentSelector({ agent_id: ID.agent, all: true })).toThrow(ToolError);
    expect(() => assertAgentSelector({ agent_id: ID.agent, agent_name: 'x' })).toThrow(ToolError);
  });
});

describe('resolvePr', () => {
  it('passes pr_id straight through without any HTTP call', async () => {
    const { api, calls } = mk({});
    expect(await resolvePr(api, { pr_id: ID.pr })).toEqual({ id: ID.pr });
    expect(calls).toHaveLength(0);
  });

  it('looks up repo + number via /pulls/lookup only', async () => {
    const { api, calls } = mk({
      'GET /pulls/lookup': { body: { id: ID.pr, repo_id: ID.repo, repo_full_name: 'acme/api', number: 9, title: 't' } },
    });
    expect(await resolvePr(api, { repo: 'acme/api', pr_number: 9 })).toEqual({ id: ID.pr, repo: 'acme/api', number: 9 });
    expect(calls.map((c) => c.path)).toEqual(['/pulls/lookup']);
    expect(calls[0]?.query).toEqual({ repo: 'acme/api', number: '9' });
  });

  it('turns a 404 into an import hint', async () => {
    const { api } = mk({ 'GET /pulls/lookup': { status: 404, body: { error: { code: 'not_found', message: 'x' } } } });
    await expect(resolvePr(api, { repo: 'acme/api', pr_number: 9 })).rejects.toThrow(/not imported.*never imports/);
  });
});

describe('resolveRepo', () => {
  const repos = [
    { id: ID.repo, full_name: 'Acme/Payments-API' },
    { id: 'other', full_name: 'acme/web' },
  ];
  it('matches full_name case-insensitively', async () => {
    const { api } = mk({ 'GET /repos': { body: repos } });
    expect((await resolveRepo(api, { repo: 'acme/payments-api' })).id).toBe(ID.repo);
  });
  it('matches by id', async () => {
    const { api } = mk({ 'GET /repos': { body: repos } });
    expect((await resolveRepo(api, { repo_id: 'other' })).full_name).toBe('acme/web');
  });
  it('lists available repos when unknown', async () => {
    const { api } = mk({ 'GET /repos': { body: repos } });
    await expect(resolveRepo(api, { repo: 'nope/nope' })).rejects.toThrow(/Available repos: Acme\/Payments-API, acme\/web/);
  });
});

describe('resolveAgentTargets', () => {
  it('all → {all:true} without HTTP', async () => {
    const { api, calls } = mk({});
    expect(await resolveAgentTargets(api, { all: true })).toEqual({ all: true });
    expect(calls).toHaveLength(0);
  });
  it('agent_id passes through', async () => {
    const { api } = mk({});
    expect(await resolveAgentTargets(api, { agent_id: ID.agent })).toEqual({ agentId: ID.agent });
  });
  it('agent_name resolves case-insensitively via GET /agents', async () => {
    const { api } = mk({ 'GET /agents': { body: [agentFixture()] } });
    expect(await resolveAgentTargets(api, { agent_name: 'security REVIEWER' })).toEqual({ agentId: ID.agent });
  });
  it('unknown / ambiguous names fail with a list', async () => {
    const { api } = mk({ 'GET /agents': { body: [agentFixture(), agentFixture({ id: 'b' })] } });
    await expect(resolveAgentTargets(api, { agent_name: 'zzz' })).rejects.toThrow(/Available agents/);
    await expect(resolveAgentTargets(api, { agent_name: 'Security Reviewer' })).rejects.toThrow(/ambiguous/);
  });
});
