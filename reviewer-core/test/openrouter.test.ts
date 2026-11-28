import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/index.js';

const Schema = z.object({ ok: z.boolean() });

/** Provider whose OpenAI client is replaced by a stub `create`. */
function stubbed() {
  const provider = new OpenRouterProvider('test-key');
  const create = vi.fn(async () => ({
    choices: [{ message: { content: '{"ok":true}' } }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  }));
  (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return { provider, create };
}

const base = {
  model: 'some/model',
  schema: Schema,
  schemaName: 'Ok',
  messages: [{ role: 'user' as const, content: 'hi' }],
};

describe('OpenRouterProvider.completeStructured — request budget', () => {
  it('honours a caller timeout and disables SDK auto-retries for that request', async () => {
    const { provider, create } = stubbed();
    const res = await provider.completeStructured({ ...base, timeoutMs: 240_000 });
    expect(res.data).toEqual({ ok: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect((create.mock.calls[0] as unknown[])[1]).toEqual({ timeout: 240_000, maxRetries: 0 });
  });

  it('keeps the client defaults when no timeout is given', async () => {
    const { provider, create } = stubbed();
    await provider.completeStructured(base);
    expect((create.mock.calls[0] as unknown[])[1]).toBeUndefined();
  });
});
