import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createApiClient } from '../src/api-client.ts';
import { createServer } from '../src/server.ts';

export interface FakeReply {
  status?: number;
  body?: unknown;
  /** Throw instead of answering (simulate a network failure). */
  throws?: unknown;
}
export type Handler = FakeReply | ((url: URL, init: RequestInit) => FakeReply | Promise<FakeReply>);

export interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  signal: AbortSignal | null | undefined;
}

/** A `fetch` double keyed by "METHOD /path". Unknown routes answer 404 and are recorded. */
export function fakeFetch(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const impl = (async (input: URL | string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    calls.push({
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      signal: init.signal,
    });
    const h = routes[`${method} ${url.pathname}`];
    if (!h) {
      return new Response(JSON.stringify({ error: { code: 'not_found', message: 'no such route' } }), { status: 404 });
    }
    const reply = typeof h === 'function' ? await h(url, init) : h;
    if (reply.throws) throw reply.throws;
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
  }) as unknown as typeof fetch;
  return { fetch: impl, calls };
}

export async function connect(routes: Record<string, Handler>) {
  const f = fakeFetch(routes);
  const api = createApiClient({ baseUrl: 'http://127.0.0.1:3001', fetch: f.fetch, timeoutMs: 2000 });
  const server = createServer(api);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await server.connect(a);
  await client.connect(b);
  return { client, server, calls: f.calls, api };
}

export const ID = {
  pr: '11111111-1111-4111-8111-111111111111',
  run: '22222222-2222-4222-8222-222222222222',
  agent: '33333333-3333-4333-8333-333333333333',
  repo: '44444444-4444-4444-8444-444444444444',
};

export const agentFixture = (over: Record<string, unknown> = {}) => ({
  id: ID.agent,
  name: 'Security Reviewer',
  description: 'Finds security bugs',
  provider: 'openai',
  model: 'gpt-4.1',
  system_prompt: 'SECRET PROMPT',
  output_schema: null,
  enabled: true,
  version: 3,
  strategy: 'single-pass',
  ci_fail_on: 'critical',
  repo_intel: true,
  skill_count: 2,
  ...over,
});

export const findingFixture = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  severity: 'WARNING',
  category: 'bug',
  title: 'A finding',
  file: 'src/a.ts',
  start_line: 3,
  end_line: 5,
  rationale: 'because',
  suggestion: null,
  confidence: 0.9,
  review_id: 'rv',
  accepted_at: null,
  dismissed_at: null,
  ...over,
});

export const runFixture = (over: Record<string, unknown> = {}) => ({
  run_id: ID.run,
  pr_id: ID.pr,
  agent_id: ID.agent,
  agent_name: 'Security Reviewer',
  provider: 'openai',
  model: 'gpt-4.1',
  status: 'done',
  error: null,
  duration_ms: 10,
  tokens_in: 1,
  tokens_out: 1,
  cost_usd: null,
  findings_count: 1,
  grounding: null,
  ran_at: null,
  score: 70,
  blockers: 0,
  ...over,
});

export const reviewFixture = (findings: unknown[]) => ({
  id: 'rv',
  pr_id: ID.pr,
  agent_id: ID.agent,
  run_id: ID.run,
  agent_name: 'Security Reviewer',
  kind: 'review',
  verdict: 'request_changes',
  summary: 's',
  score: 70,
  model: 'gpt-4.1',
  cost_usd: null,
  tokens_in: 1,
  tokens_out: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  findings,
});
