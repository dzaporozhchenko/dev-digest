import type { ToolAnnotations } from '@modelcontextprotocol/server';
import type { ApiClient } from '../api-client.ts';

export type JsonSchema = Record<string, unknown>;

export interface ToolContext {
  api: ApiClient;
  /** Aborted when the MCP client cancels the request. */
  signal: AbortSignal;
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  /** Hand-written JSON Schema (flat object, no top-level oneOf/anyOf/allOf). */
  inputSchema: JsonSchema;
  /** Omitted for tools whose result shape is not fixed yet (the blast-radius stub). */
  outputSchema?: JsonSchema;
  annotations: ToolAnnotations;
  /** Validates `rawArgs` (Zod), does the work, returns the structured result. Throws `ToolError`. */
  run(rawArgs: unknown, ctx: ToolContext): Promise<Record<string, unknown>>;
}

/** Shared JSON-Schema fragments. */
export const UUID = { type: 'string', format: 'uuid' } as const;
export const PR_REF_PROPERTIES = {
  pr_id: { ...UUID, description: 'DevDigest PR id (uuid). Alternative to repo + pr_number.' },
  repo: {
    type: 'string',
    pattern: '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$',
    description: 'Repo full name "owner/name". Use with pr_number.',
  },
  pr_number: { type: 'integer', minimum: 1, description: 'PR number within repo. Use with repo.' },
} as const;
