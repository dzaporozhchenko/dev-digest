import { describe, expect, it } from 'vitest';
import { createApiClient } from '../src/api-client.ts';
import { ToolError } from '../src/errors.ts';
import { fakeFetch } from './helpers.ts';

const client = (routes: Parameters<typeof fakeFetch>[0], timeoutMs = 1000) => {
  const f = fakeFetch(routes);
  return { api: createApiClient({ baseUrl: 'http://127.0.0.1:3001', fetch: f.fetch, timeoutMs }), calls: f.calls };
};

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as ToolError;
  }
  throw new Error('expected rejection');
};

describe('api client', () => {
  it('GETs JSON with query params', async () => {
    const { api, calls } = client({ 'GET /x': { body: { ok: 1 } } });
    expect(await api.get('/x', { query: { a: 'b c', n: 2 } })).toEqual({ ok: 1 });
    expect(calls[0]?.query).toEqual({ a: 'b c', n: '2' });
  });

  it('POSTs a JSON body', async () => {
    const { api, calls } = client({ 'POST /y': { body: { id: 1 } } });
    await api.post('/y', { all: true });
    expect(calls[0]?.body).toEqual({ all: true });
  });

  it('maps ECONNREFUSED to an actionable message', async () => {
    const cause = Object.assign(new Error('connect'), { code: 'ECONNREFUSED' });
    const { api } = client({ 'GET /x': { throws: new TypeError('fetch failed', { cause }) } });
    const e = await failure(api.get('/x'));
    expect(e).toBeInstanceOf(ToolError);
    expect(e.message).toContain('./scripts/dev.sh');
    expect(e.code).toBe('api_unreachable');
  });

  it('maps a 404 envelope to code: message', async () => {
    const { api } = client({
      'GET /x': { status: 404, body: { error: { code: 'not_found', message: 'Run not found', details: null } } },
    });
    const e = await failure(api.get('/x'));
    expect(e.code).toBe('not_found');
    expect(e.message).toBe('not_found: Run not found');
  });

  it('maps 422 validation errors', async () => {
    const { api } = client({
      'GET /x': { status: 422, body: { error: { code: 'validation_error', message: 'bad repo' } } },
    });
    expect((await failure(api.get('/x'))).message).toBe('validation_error: bad repo');
  });

  it('maps 429 to a rate-limit message', async () => {
    const { api } = client({ 'POST /x': { status: 429, body: { error: { code: 'rate_limited', message: 'slow' } } } });
    const e = await failure(api.post('/x', {}));
    expect(e.code).toBe('rate_limited');
    expect(e.message).toContain('retry in a minute');
  });

  it('maps 5xx and truncates long messages to <= 300 chars', async () => {
    const { api } = client({
      'GET /x': { status: 500, body: { error: { code: 'internal', message: 'x'.repeat(2000) } } },
    });
    const e = await failure(api.get('/x'));
    expect(e.message).toContain('500');
    expect(e.message.length).toBeLessThanOrEqual(300);
  });

  it('survives a non-JSON error body', async () => {
    const f = createApiClient({
      baseUrl: 'http://127.0.0.1:3001',
      timeoutMs: 1000,
      fetch: (async () => new Response('<html>', { status: 502, statusText: 'Bad Gateway' })) as unknown as typeof fetch,
    });
    expect((await failure(f.get('/x'))).message).toContain('502');
  });

  it('times out slow calls', async () => {
    // The fake never answers, so only the timeout signal can end the call.
    const f = createApiClient({
      baseUrl: 'http://127.0.0.1:3001',
      timeoutMs: 20,
      fetch: ((_u: unknown, init: RequestInit) =>
        new Promise((_res, rej) => {
          init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        })) as unknown as typeof fetch,
    });
    const e = await failure(f.get('/slow'));
    expect(e.code).toBe('timeout');
  });

  it('forwards the caller abort signal and reports cancellation', async () => {
    const ctrl = new AbortController();
    const f = createApiClient({
      baseUrl: 'http://127.0.0.1:3001',
      timeoutMs: 5000,
      fetch: ((_u: unknown, init: RequestInit) =>
        new Promise((_res, rej) => {
          init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        })) as unknown as typeof fetch,
    });
    const p = failure(f.get('/x', { signal: ctrl.signal }));
    ctrl.abort();
    expect((await p).code).toBe('cancelled');
  });
});
