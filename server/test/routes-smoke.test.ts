import { describe, it, expect, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';

/**
 * No-DB route smoke tests via app.inject(). `/health` and the validation/error
 * envelope don't touch the database (postgres-js connects lazily), so these run
 * without Docker. DB-backed routes are covered in integration.test.ts.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

describe('routes (no DB)', () => {
  it('GET /health → ok', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('POST /settings/test-connection (github) returns structured ConnTestResult', async () => {
    const app = await buildApp({
      config,
      overrides: { github: new MockGitHubClient({ login: 'octocat' }) },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'github' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.provider).toBe('github');
    expect(body.ok).toBe(true);
    expect(body.message).toContain('octocat');
    await app.close();
  });

  it('POST /settings/test-connection (openai) uses injected LLM listModels', async () => {
    const app = await buildApp({
      config,
      overrides: {
        llm: { openai: new MockLLMProvider('openai', { models: [{ id: 'gpt-4.1', provider: 'openai' }] }) },
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'openai' },
    });
    expect(res.json().ok).toBe(true);
    await app.close();
  });

  it('onboarding routes reject a non-uuid repo id with 422', async () => {
    const app = await buildApp({ config });
    const get = await app.inject({ method: 'GET', url: '/repos/not-a-uuid/onboarding' });
    const post = await app.inject({ method: 'POST', url: '/repos/not-a-uuid/onboarding/generate' });
    expect(get.statusCode).toBe(422);
    expect(post.statusCode).toBe(422);
    await app.close();
  });

  it('returns 422 structured error on invalid body', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      payload: { provider: 'not-a-provider' },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
    await app.close();
  });

  it('intent routes validate input before touching the DB (422)', async () => {
    const app = await buildApp({ config });
    const bad = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/intent' });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('validation_error');
    const badBody = await app.inject({
      method: 'POST',
      url: '/pulls/00000000-0000-4000-8000-000000000000/intent/derive',
      payload: { force: 'yes' },
    });
    expect(badBody.statusCode).toBe(422);
    await app.close();
  });

  it('run + PR lookup routes validate input before touching the DB (422)', async () => {
    const app = await buildApp({ config });
    const badRun = await app.inject({ method: 'GET', url: '/runs/not-a-uuid' });
    expect(badRun.statusCode).toBe(422);
    expect(badRun.json().error.code).toBe('validation_error');
    const badRepo = await app.inject({ method: 'GET', url: '/pulls/lookup?repo=x&number=1' });
    expect(badRepo.statusCode).toBe(422);
    const badNumber = await app.inject({ method: 'GET', url: '/pulls/lookup?repo=a/b&number=0' });
    expect(badNumber.statusCode).toBe(422);
    await app.close();
  });

  it('blast + history routes validate the id before touching the DB (422)', async () => {
    const app = await buildApp({ config });
    for (const suffix of ['blast', 'history']) {
      const bad = await app.inject({ method: 'GET', url: `/pulls/not-a-uuid/${suffix}` });
      expect(bad.statusCode).toBe(422);
      expect(bad.json().error.code).toBe('validation_error');
    }
    await app.close();
  });

  it('smart-diff route validates the id before touching the DB (422)', async () => {
    const app = await buildApp({ config });
    const bad = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/smart-diff' });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('validation_error');
    await app.close();
  });
});
