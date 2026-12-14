import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';
import { OpenRouterProvider } from '@devdigest/reviewer-core';

const schema = z.object({ ok: z.boolean() });
const messages = [{ role: 'user' as const, content: 'hi' }];

function boom() {
  return Object.assign(new Error('upstream'), { status: 500 });
}

type Stubbable = { client: unknown };

describe('completeStructured transport retries', () => {
  const cases: Array<{ name: string; make: () => { p: unknown; create: ReturnType<typeof vi.fn> } }> = [
    {
      name: 'openai',
      make: () => {
        const create = vi.fn().mockRejectedValue(boom());
        const p = new OpenAIProvider('k');
        (p as unknown as Stubbable).client = { chat: { completions: { create } } };
        return { p, create };
      },
    },
    {
      name: 'anthropic',
      make: () => {
        const create = vi.fn().mockRejectedValue(boom());
        const p = new AnthropicProvider('k');
        (p as unknown as Stubbable).client = { messages: { create } };
        return { p, create };
      },
    },
  ];

  for (const c of cases) {
    it(`${c.name}: maxRetries:0 makes exactly one HTTP call on 500`, async () => {
      const { p, create } = c.make();
      await expect(
        (p as OpenAIProvider).completeStructured({
          model: 'm',
          messages,
          schema,
          schemaName: 'x',
          maxRetries: 0,
        }),
      ).rejects.toMatchObject({ status: 500 });
      expect(create).toHaveBeenCalledTimes(1);
      // The SDK's own retry (default maxRetries 2) must be disabled per request too.
      expect(create.mock.calls[0]?.[1]).toEqual({ maxRetries: 0 });
    });

    it(`${c.name}: default keeps transport retry (more than one call)`, async () => {
      // Fake timers: withRetry backs off with real setTimeout (250 ms × 2^n),
      // which made this case take >20 s for anthropic.
      vi.useFakeTimers();
      try {
        const { p, create } = c.make();
        const settled = expect(
          (p as OpenAIProvider).completeStructured({ model: 'm', messages, schema, schemaName: 'x' }),
        ).rejects.toMatchObject({ status: 500 });
        await vi.runAllTimersAsync();
        await settled;
        expect(create.mock.calls.length).toBeGreaterThan(1);
      } finally {
        vi.useRealTimers();
      }
    });
  }
});

describe('openrouter completeStructured with a caller timeout', () => {
  const make = (create: ReturnType<typeof vi.fn>) => {
    const p = new OpenRouterProvider('k');
    (p as unknown as Stubbable).client = { chat: { completions: { create } } };
    return p;
  };
  const req = { model: 'm', messages, schema, schemaName: 'x', maxRetries: 0, timeoutMs: 1000 };

  it('makes exactly one HTTP call on 500', async () => {
    const create = vi.fn().mockRejectedValue(boom());
    await expect(make(create).completeStructured(req)).rejects.toMatchObject({ status: 500 });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[1]).toEqual({ timeout: 1000, maxRetries: 0 });
  });

  it('makes exactly one HTTP call on invalid JSON', async () => {
    const create = vi.fn().mockResolvedValue({ choices: [{ message: { content: 'not json' } }] });
    await expect(make(create).completeStructured(req)).rejects.toThrow(/failed schema validation/);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
