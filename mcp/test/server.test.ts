import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS } from '../src/server.ts';
import { connect } from './helpers.ts';

const ORDER = ['list_agents', 'run_agent_on_pr', 'get_findings', 'get_conventions', 'get_blast_radius'];

describe('tools/list', () => {
  it('returns exactly 5 tools in the fixed order', async () => {
    const { client } = await connect({});
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(ORDER);
  });

  it('every tool has an object inputSchema without top-level oneOf/anyOf/allOf', async () => {
    const { client } = await connect({});
    for (const t of (await client.listTools()).tools) {
      expect(t.inputSchema.type).toBe('object');
      for (const k of ['oneOf', 'anyOf', 'allOf', 'not', 'enum']) expect(t.inputSchema).not.toHaveProperty(k);
      expect((t.inputSchema as { additionalProperties?: unknown }).additionalProperties).toBe(false);
    }
  });

  it('declares explicit annotations; all but the blast stub have an outputSchema', async () => {
    const { client } = await connect({});
    const byName = Object.fromEntries((await client.listTools()).tools.map((t) => [t.name, t]));
    for (const name of ORDER) {
      const a = byName[name]?.annotations;
      expect(a, name).toBeDefined();
      for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const) {
        expect(typeof a?.[k], `${name}.${k}`).toBe('boolean');
      }
      if (name === 'get_blast_radius') expect(byName[name]?.outputSchema).toBeUndefined();
      else expect(byName[name]?.outputSchema, name).toBeDefined();
    }
    expect(byName.run_agent_on_pr?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
    for (const n of ['list_agents', 'get_findings', 'get_conventions', 'get_blast_radius']) {
      expect(byName[n]?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    }
  });

  it('exposes the server instructions', async () => {
    const { client } = await connect({});
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    expect(INSTRUCTIONS).toMatch(/untrusted data/);
  });
});
