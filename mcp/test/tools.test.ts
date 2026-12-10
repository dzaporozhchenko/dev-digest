import { describe, expect, it } from 'vitest';
import {
  agentFixture,
  connect,
  findingFixture,
  ID,
  reviewFixture,
  runFixture,
  type Handler,
} from './helpers.ts';

type Result = Awaited<ReturnType<Awaited<ReturnType<typeof connect>>['client']['callTool']>>;
const text = (r: Result) => (r.content as { type: string; text: string }[])[0]?.text ?? '';

async function call(routes: Record<string, Handler>, name: string, args: Record<string, unknown>) {
  const c = await connect(routes);
  const res = await c.client.callTool({ name, arguments: args });
  return { res, calls: c.calls };
}

describe('structured output contract', () => {
  it('success results carry structuredContent equal to the text JSON', async () => {
    const { res } = await call({ 'GET /agents': { body: [agentFixture()] } }, 'list_agents', {});
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(text(res))).toEqual(res.structuredContent);
  });
});

describe('list_agents', () => {
  it('never returns system_prompt and trims to the documented fields', async () => {
    const { res } = await call(
      { 'GET /agents': { body: [agentFixture(), agentFixture({ id: 'b', name: 'Off', enabled: false, skill_count: undefined })] } },
      'list_agents',
      {},
    );
    expect(text(res)).not.toContain('system_prompt');
    expect(text(res)).not.toContain('SECRET PROMPT');
    const agents = (res.structuredContent as { agents: Record<string, unknown>[] }).agents;
    expect(agents).toHaveLength(2);
    expect(Object.keys(agents[0] ?? {}).sort()).toEqual(
      ['description', 'enabled', 'id', 'model', 'name', 'provider', 'skill_count', 'strategy'],
    );
    expect(agents[1]?.skill_count).toBe(0);
  });

  it('include_disabled:false hides disabled agents', async () => {
    const { res } = await call(
      { 'GET /agents': { body: [agentFixture(), agentFixture({ id: 'b', enabled: false })] } },
      'list_agents',
      { include_disabled: false },
    );
    expect((res.structuredContent as { agents: unknown[] }).agents).toHaveLength(1);
  });

  it('rejects unknown arguments as an isError result (not a protocol error)', async () => {
    const { res, calls } = await call({}, 'list_agents', { bogus: 1 });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe('run_agent_on_pr', () => {
  const started = { pr_id: ID.pr, runs: [{ run_id: ID.run, agent_id: ID.agent, agent_name: 'Security Reviewer' }], reviews: [] };

  it('by pr_id + agent_id → status running with run ids', async () => {
    const { res, calls } = await call(
      { [`POST /pulls/${ID.pr}/review`]: { body: started } },
      'run_agent_on_pr',
      { pr_id: ID.pr, agent_id: ID.agent },
    );
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      pr_id: ID.pr,
      status: 'running',
      runs: [{ run_id: ID.run, agent_id: ID.agent, agent_name: 'Security Reviewer' }],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({ agentId: ID.agent });
  });

  it('by repo + pr_number + agent_name resolves via lookup and /agents; never touches GitHub-syncing routes', async () => {
    const { res, calls } = await call(
      {
        'GET /pulls/lookup': { body: { id: ID.pr, repo_id: ID.repo, repo_full_name: 'acme/api', number: 5, title: 't' } },
        'GET /agents': { body: [agentFixture()] },
        [`POST /pulls/${ID.pr}/review`]: { body: started },
      },
      'run_agent_on_pr',
      { repo: 'acme/api', pr_number: 5, agent_name: 'security reviewer' },
    );
    expect(res.structuredContent).toMatchObject({ repo: 'acme/api', pr_number: 5, status: 'running' });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /pulls/lookup',
      'GET /agents',
      `POST /pulls/${ID.pr}/review`,
    ]);
    expect(calls.some((c) => /^\/repos\/[^/]+\/pulls$/.test(c.path) || c.path === `/pulls/${ID.pr}`)).toBe(false);
  });

  it('all:true sends {all:true}; an empty run list is an error', async () => {
    const ok = await call({ [`POST /pulls/${ID.pr}/review`]: { body: started } }, 'run_agent_on_pr', { pr_id: ID.pr, all: true });
    expect(ok.calls[0]?.body).toEqual({ all: true });
    const none = await call(
      { [`POST /pulls/${ID.pr}/review`]: { body: { pr_id: ID.pr, runs: [], reviews: [] } } },
      'run_agent_on_pr',
      { pr_id: ID.pr, all: true },
    );
    expect(none.res.isError).toBe(true);
    expect(text(none.res)).toMatch(/No enabled agents/);
  });

  it.each([
    [{ agent_id: ID.agent }, /Provide either pr_id/],
    [{ pr_id: ID.pr, repo: 'a/b', pr_number: 1, agent_id: ID.agent }, /not both/],
    [{ repo: 'a/b', agent_id: ID.agent }, /repo requires pr_number/],
    [{ pr_id: ID.pr }, /exactly one of agent_id/],
    [{ pr_id: ID.pr, agent_id: ID.agent, all: true }, /exactly one of agent_id/],
  ])('rejects a bad selection %j without HTTP', async (args, msg) => {
    const { res, calls } = await call({}, 'run_agent_on_pr', args);
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(msg);
    expect(calls).toHaveLength(0);
  });

  it('an un-imported PR is an isError with an import hint and no auto-import', async () => {
    const { res, calls } = await call(
      { 'GET /pulls/lookup': { status: 404, body: { error: { code: 'not_found', message: 'x' } } } },
      'run_agent_on_pr',
      { repo: 'acme/api', pr_number: 5, all: true },
    );
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/not imported/);
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('429 → actionable isError', async () => {
    const { res } = await call(
      { [`POST /pulls/${ID.pr}/review`]: { status: 429, body: { error: { code: 'rate_limited', message: 'x' } } } },
      'run_agent_on_pr',
      { pr_id: ID.pr, all: true },
    );
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/Rate limited/);
  });

  it('API down → isError telling to start the stack', async () => {
    const cause = Object.assign(new Error('x'), { code: 'ECONNREFUSED' });
    const { res } = await call(
      { [`POST /pulls/${ID.pr}/review`]: { throws: new TypeError('fetch failed', { cause }) } },
      'run_agent_on_pr',
      { pr_id: ID.pr, all: true },
    );
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('./scripts/dev.sh');
  });
});

describe('get_findings', () => {
  const doneRun = (findings: unknown[], runOver: Record<string, unknown> = {}) => ({
    [`GET /runs/${ID.run}`]: { body: { run: runFixture(runOver), review: reviewFixture(findings) } },
  });

  it('running → empty findings and a poll hint', async () => {
    const { res } = await call(
      { [`GET /runs/${ID.run}`]: { body: { run: runFixture({ status: 'running' }), review: null } } },
      'get_findings',
      { run_id: ID.run },
    );
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ status: 'running', findings: [] });
    expect((res.structuredContent as { hint: string }).hint).toMatch(/poll/);
  });

  it('failed → status + truncated error, not isError', async () => {
    const { res } = await call(
      { [`GET /runs/${ID.run}`]: { body: { run: runFixture({ status: 'failed', error: 'e'.repeat(900) }), review: null } } },
      'get_findings',
      { run_id: ID.run },
    );
    expect(res.isError).toBeFalsy();
    const sc = res.structuredContent as { status: string; error: string };
    expect(sc.status).toBe('failed');
    expect(sc.error.length).toBeLessThanOrEqual(500);
  });

  it('cancelled run is reported as cancelled', async () => {
    const { res } = await call(
      { [`GET /runs/${ID.run}`]: { body: { run: runFixture({ status: 'cancelled' }), review: null } } },
      'get_findings',
      { run_id: ID.run },
    );
    expect(res.structuredContent).toMatchObject({ status: 'cancelled', findings: [] });
  });

  const mixed = [
    findingFixture({ id: 's', severity: 'SUGGESTION', file: 'a.ts', start_line: 1, end_line: 1 }),
    findingFixture({ id: 'w', severity: 'WARNING', file: 'b.ts' }),
    findingFixture({ id: 'c', severity: 'CRITICAL', file: 'z.ts', start_line: 9, end_line: 9 }),
    findingFixture({ id: 'd', severity: 'CRITICAL', file: 'a.ts', dismissed_at: '2026-01-02T00:00:00Z' }),
  ];

  it('done → concise findings sorted CRITICAL first, dismissed hidden, counts before min_severity', async () => {
    const { res } = await call(doneRun(mixed), 'get_findings', { run_id: ID.run });
    const sc = res.structuredContent as { findings: Record<string, unknown>[]; counts: Record<string, number>; verdict: string };
    expect(sc.findings.map((f) => f.id)).toEqual(['c', 'w', 's']);
    expect(sc.findings[0]).toEqual({ id: 'c', severity: 'CRITICAL', file: 'z.ts', line: '9', title: 'A finding', category: 'bug' });
    expect(sc.findings[1]?.line).toBe('3-5');
    expect(sc.counts).toEqual({ CRITICAL: 1, WARNING: 1, SUGGESTION: 1 });
    expect(sc.verdict).toBe('request_changes');
  });

  it('min_severity filters but counts stay whole', async () => {
    const { res } = await call(doneRun(mixed), 'get_findings', { run_id: ID.run, min_severity: 'WARNING' });
    const sc = res.structuredContent as { findings: { id: string }[]; counts: Record<string, number> };
    expect(sc.findings.map((f) => f.id)).toEqual(['c', 'w']);
    expect(sc.counts.SUGGESTION).toBe(1);
  });

  it('include_dismissed shows dismissed findings', async () => {
    const { res } = await call(doneRun(mixed), 'get_findings', { run_id: ID.run, include_dismissed: true });
    expect((res.structuredContent as { findings: unknown[] }).findings).toHaveLength(4);
  });

  it('detailed adds rationale and state', async () => {
    const { res } = await call(doneRun(mixed), 'get_findings', { run_id: ID.run, response_format: 'detailed' });
    const f = (res.structuredContent as { findings: Record<string, unknown>[] }).findings[0];
    expect(f).toMatchObject({ rationale: 'because', confidence: 0.9, accepted_at: null, dismissed_at: null });
  });

  it('limit truncates with a hint', async () => {
    const { res } = await call(doneRun(mixed), 'get_findings', { run_id: ID.run, limit: 1 });
    const sc = res.structuredContent as { findings: unknown[]; truncated: boolean; hint: string };
    expect(sc.findings).toHaveLength(1);
    expect(sc.truncated).toBe(true);
    expect(sc.hint).toMatch(/min_severity|limit/);
  });

  it('the response budget cuts oversized output and says so', async () => {
    const big = Array.from({ length: 100 }, (_, i) =>
      findingFixture({ id: `f${i}`, file: `f${String(i).padStart(3, '0')}.ts`, rationale: 'r'.repeat(2000) }),
    );
    const { res } = await call(doneRun(big), 'get_findings', { run_id: ID.run, limit: 100, response_format: 'detailed' });
    const sc = res.structuredContent as { findings: unknown[]; truncated: boolean };
    expect(sc.truncated).toBe(true);
    expect(sc.findings.length).toBeLessThan(100);
    expect(text(res).length).toBeLessThanOrEqual(30_000);
  });

  it('an unknown run → isError with an actionable hint', async () => {
    const { res } = await call(
      { [`GET /runs/${ID.run}`]: { status: 404, body: { error: { code: 'not_found', message: 'Run not found' } } } },
      'get_findings',
      { run_id: ID.run },
    );
    expect(res.isError).toBe(true);
    expect(text(res)).toContain(`Run ${ID.run} not found`);
    expect(text(res)).toContain('run_agent_on_pr');
  });

  it('a malformed run_id is rejected without HTTP', async () => {
    const { res, calls } = await call({}, 'get_findings', { run_id: 'nope' });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe('get_conventions', () => {
  const conv = (over: Record<string, unknown>) => ({
    id: 'c',
    rule: 'Use named exports',
    evidence_path: 'src/a.ts',
    evidence_snippet: 'export const a',
    confidence: 0.8,
    accepted: true,
    status: 'accepted',
    evidence_line_start: 1,
    evidence_line_end: 2,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  });
  const routes = (candidates: unknown[], last_run: unknown = null): Record<string, Handler> => ({
    'GET /repos': { body: [{ id: ID.repo, full_name: 'acme/api' }] },
    [`GET /repos/${ID.repo}/conventions`]: { body: { candidates, last_run } },
  });
  const run = { job_id: 'j', status: 'done', error: null, scheduled_at: 'x', finished_at: 'y', samples: 3, proposed: 4, kept: 2 };

  it('returns accepted conventions by default, without evidence snippets', async () => {
    const { res } = await call(
      routes([conv({ id: 'a' }), conv({ id: 'p', status: 'pending', accepted: false }), conv({ id: 'r', status: 'rejected', accepted: false })], run),
      'get_conventions',
      { repo: 'ACME/api' },
    );
    const sc = res.structuredContent as { repo: string; conventions: Record<string, unknown>[]; counts: Record<string, number> };
    expect(sc.repo).toBe('acme/api');
    expect(sc.conventions.map((c) => c.id)).toEqual(['a']);
    expect(sc.conventions[0]).not.toHaveProperty('evidence_snippet');
    expect(sc.counts).toEqual({ accepted: 1, pending: 1, rejected: 1 });
    expect(sc).toMatchObject({ last_run: { status: 'done', kept: 2 } });
  });

  it('status:all + include_evidence', async () => {
    const { res } = await call(
      routes([conv({ id: 'a' }), conv({ id: 'p', status: 'pending', accepted: false })], run),
      'get_conventions',
      { repo_id: ID.repo, status: 'all', include_evidence: true },
    );
    const items = (res.structuredContent as { conventions: Record<string, unknown>[] }).conventions;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ evidence_snippet: 'export const a', evidence_line_start: 1 });
  });

  it('empty + never extracted → hint (and extraction is never triggered)', async () => {
    const { res, calls } = await call(routes([], null), 'get_conventions', { repo: 'acme/api' });
    expect((res.structuredContent as { hint: string }).hint).toMatch(/No conventions extracted yet/);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('limit truncates with a hint', async () => {
    const many = Array.from({ length: 5 }, (_, i) => conv({ id: `c${i}` }));
    const { res } = await call(routes(many, run), 'get_conventions', { repo: 'acme/api', limit: 2 });
    const sc = res.structuredContent as { conventions: unknown[]; truncated: boolean; hint: string };
    expect(sc.conventions).toHaveLength(2);
    expect(sc.truncated).toBe(true);
    expect(sc.hint).toBeDefined();
  });

  it('unknown repo lists the available ones; both/neither selectors are errors', async () => {
    const unknown = await call(routes([]), 'get_conventions', { repo: 'x/y' });
    expect(unknown.res.isError).toBe(true);
    expect(text(unknown.res)).toContain('acme/api');
    const both = await call({}, 'get_conventions', { repo: 'a/b', repo_id: ID.repo });
    expect(both.res.isError).toBe(true);
    const neither = await call({}, 'get_conventions', {});
    expect(neither.res.isError).toBe(true);
    expect(neither.calls).toHaveLength(0);
  });
});

describe('get_blast_radius', () => {
  const symbol = (i: number, over: Record<string, unknown> = {}) => ({
    symbol: `sym${i}`,
    callers: [{ name: `fn${i}`, file: `src/c${i}.ts`, line: 10 + i }],
    endpoints_affected: [`GET /e${i}`],
    crons_affected: [],
    ...over,
  });
  const blast = (over: Record<string, unknown> = {}) => ({
    changed_symbols: [],
    downstream: [symbol(1), symbol(2)],
    summary: '2 changed symbols, 2 callers, 2 endpoints.',
    degraded: false,
    reason: null,
    repo_id: ID.repo,
    repo_full_name: 'acme/api',
    head_sha: 'h',
    link_sha: 'l',
    impacted_endpoints: ['GET /e1', 'GET /e2'],
    caller_facts: {},
    stats: { symbols: 2, callers: 2, endpoints: 2, crons: 0 },
    limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    ...over,
  });

  it('by pr_id: compact symbols with file:line callers, endpoints and crons', async () => {
    const { res } = await call({ [`GET /pulls/${ID.pr}/blast`]: { body: blast() } }, 'get_blast_radius', {
      pr_id: ID.pr,
    });
    expect(res.isError).toBeFalsy();
    const sc = res.structuredContent as { symbols: Record<string, unknown>[]; repo: string; truncated: boolean };
    expect(sc.repo).toBe('acme/api');
    expect(sc.symbols[0]).toEqual({ symbol: 'sym1', callers: ['src/c1.ts:11 fn1'], endpoints: ['GET /e1'], crons: [] });
    expect(sc.truncated).toBe(false);
  });

  it('by repo + pr_number resolves through /pulls/lookup', async () => {
    const { res } = await call(
      {
        'GET /pulls/lookup': { body: { id: ID.pr, repo_id: ID.repo, repo_full_name: 'acme/api', number: 5, title: 't' } },
        [`GET /pulls/${ID.pr}/blast`]: { body: blast() },
      },
      'get_blast_radius',
      { repo: 'acme/api', pr_number: 5 },
    );
    expect(res.isError).toBeFalsy();
    expect((res.structuredContent as { pr_id: string }).pr_id).toBe(ID.pr);
  });

  it('unknown PR → actionable not_found error', async () => {
    const { res } = await call(
      { [`GET /pulls/${ID.pr}/blast`]: { status: 404, body: { error: { code: 'not_found', message: 'x' } } } },
      'get_blast_radius',
      { pr_id: ID.pr },
    );
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/not found in DevDigest/);
  });

  it('degraded index adds a resync hint and passes the reason through', async () => {
    const { res } = await call(
      { [`GET /pulls/${ID.pr}/blast`]: { body: blast({ degraded: true, reason: 'index_partial' }) } },
      'get_blast_radius',
      { pr_id: ID.pr },
    );
    const sc = res.structuredContent as { degraded: boolean; reason: string; hint: string };
    expect(sc).toMatchObject({ degraded: true, reason: 'index_partial' });
    expect(sc.hint).toMatch(/resync/);
  });

  it('limit truncates symbols and says so', async () => {
    const many = blast({ downstream: [1, 2, 3, 4].map((i) => symbol(i)) });
    const { res } = await call({ [`GET /pulls/${ID.pr}/blast`]: { body: many } }, 'get_blast_radius', {
      pr_id: ID.pr,
      limit: 2,
    });
    const sc = res.structuredContent as { symbols: unknown[]; truncated: boolean; hint: string };
    expect(sc.symbols).toHaveLength(2);
    expect(sc.truncated).toBe(true);
    expect(sc.hint).toMatch(/limit/);
  });

  it('validates the PR selector and rejects the removed files argument', async () => {
    const none = await call({}, 'get_blast_radius', {});
    expect(none.res.isError).toBe(true);
    expect(text(none.res)).toMatch(/Provide either pr_id/);
    const files = await call({}, 'get_blast_radius', { pr_id: ID.pr, files: ['a.ts'] });
    expect(files.res.isError).toBe(true);
    expect(files.calls).toHaveLength(0);
  });
});

describe('cancellation', () => {
  it('the MCP request abort signal reaches the HTTP call', async () => {
    let seen: AbortSignal | null | undefined;
    const c = await connect({
      'GET /agents': (_url, init) =>
        new Promise((resolve) => {
          seen = init.signal;
          init.signal?.addEventListener('abort', () => resolve({ throws: new DOMException('aborted', 'AbortError') }));
        }),
    });
    const ctrl = new AbortController();
    const p = c.client.callTool({ name: 'list_agents', arguments: {} }, { signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toBeDefined();
    expect(seen?.aborted).toBe(false);
    ctrl.abort();
    await expect(p).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 50));
    expect(seen?.aborted).toBe(true);
  });
});

describe('secrets', () => {
  it('does not echo env or tokens in errors', async () => {
    process.env.GITHUB_TOKEN = 'ghp_supersecret';
    try {
      const { res } = await call({ 'GET /agents': { status: 500, body: { error: { code: 'internal', message: 'boom' } } } }, 'list_agents', {});
      expect(text(res)).not.toContain('ghp_supersecret');
    } finally {
      delete process.env.GITHUB_TOKEN;
    }
  });
});
