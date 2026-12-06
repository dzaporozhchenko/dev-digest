import { z } from 'zod';
import { parseArgs, truncateText } from '../format.ts';
import type { ApiAgent } from '../api-types.ts';
import type { ToolDef } from './types.ts';

const Args = z.strictObject({ include_disabled: z.boolean().optional() });

export const listAgents: ToolDef = {
  name: 'list_agents',
  title: 'List review agents',
  description:
    'List DevDigest review agents (id, name, description, provider, model, enabled, strategy, skill_count). ' +
    'Use to pick an agent_id or agent_name for run_agent_on_pr. System prompts are never returned.',
  inputSchema: {
    type: 'object',
    properties: {
      include_disabled: {
        type: 'boolean',
        default: true,
        description: 'Include disabled agents. Default true.',
      },
    },
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    properties: {
      agents: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            description: { type: 'string' },
            provider: { type: 'string' },
            model: { type: 'string' },
            enabled: { type: 'boolean' },
            strategy: { type: 'string' },
            skill_count: { type: 'integer' },
          },
          required: ['id', 'name', 'description', 'provider', 'model', 'enabled', 'strategy', 'skill_count'],
          additionalProperties: false,
        },
      },
    },
    required: ['agents'],
    additionalProperties: false,
  },
  annotations: {
    title: 'List review agents',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  async run(rawArgs, { api, signal }) {
    const args = parseArgs(Args, rawArgs);
    const includeDisabled = args.include_disabled ?? true;
    const all = await api.get<ApiAgent[]>('/agents', { signal });
    const agents = all
      .filter((a) => includeDisabled || a.enabled)
      // Explicit allow-list: system_prompt, output_schema, version, ci_fail_on, repo_intel stay out.
      .map((a) => ({
        id: a.id,
        name: a.name,
        description: truncateText(a.description, 300),
        provider: a.provider,
        model: a.model,
        enabled: a.enabled,
        strategy: a.strategy,
        skill_count: a.skill_count ?? 0,
      }));
    return { agents };
  },
};
