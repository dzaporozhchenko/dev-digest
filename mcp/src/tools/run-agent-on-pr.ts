import { z } from 'zod';
import { parseArgs } from '../format.ts';
import { ToolError } from '../errors.ts';
import { resolveAgentTargets, resolvePr } from '../resolve.ts';
import type { ReviewRunResponse } from '../api-types.ts';
import { PR_REF_PROPERTIES, UUID, type ToolDef } from './types.ts';

const Args = z.strictObject({
  pr_id: z.guid().optional(),
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).optional(),
  pr_number: z.number().int().min(1).optional(),
  agent_id: z.guid().optional(),
  agent_name: z.string().min(1).max(200).optional(),
  all: z.literal(true).optional(),
});

export const runAgentOnPr: ToolDef = {
  name: 'run_agent_on_pr',
  title: 'Run a review agent on a PR',
  description:
    'Start an async DevDigest review of an already-imported PR. Select the PR by pr_id, or repo + pr_number; ' +
    'select the agent by agent_id, agent_name, or all:true (every enabled agent). Returns run_ids immediately ' +
    '(status "running"); poll get_findings(run_id). Spends LLM tokens. Does not import PRs.',
  inputSchema: {
    type: 'object',
    properties: {
      ...PR_REF_PROPERTIES,
      agent_id: { ...UUID, description: 'Agent id from list_agents.' },
      agent_name: { type: 'string', description: 'Agent name from list_agents (case-insensitive, exact).' },
      all: { type: 'boolean', const: true, description: 'Run every enabled agent. Only true is allowed.' },
    },
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    properties: {
      pr_id: { type: 'string' },
      repo: { type: 'string', description: 'Present when the PR was addressed by repo + pr_number.' },
      pr_number: { type: 'integer', description: 'Present when the PR was addressed by repo + pr_number.' },
      status: { type: 'string', const: 'running' },
      runs: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            run_id: { type: 'string' },
            agent_id: { type: 'string' },
            agent_name: { type: 'string' },
          },
          required: ['run_id', 'agent_id', 'agent_name'],
          additionalProperties: false,
        },
      },
      next: { type: 'string' },
    },
    required: ['pr_id', 'status', 'runs', 'next'],
    additionalProperties: false,
  },
  annotations: {
    title: 'Run a review agent on a PR',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  async run(rawArgs, { api, signal }) {
    const args = parseArgs(Args, rawArgs);
    const pr = await resolvePr(api, args, { signal });
    const target = await resolveAgentTargets(api, args, { signal });
    const res = await api.post<ReviewRunResponse>(`/pulls/${pr.id}/review`, target, { signal });
    if (res.runs.length === 0) {
      throw new ToolError('No enabled agents to run. Enable an agent in DevDigest, or pass agent_id.', 'no_agents');
    }
    return {
      pr_id: pr.id,
      ...(pr.repo !== undefined ? { repo: pr.repo } : {}),
      ...(pr.number !== undefined ? { pr_number: pr.number } : {}),
      status: 'running',
      runs: res.runs.map((r) => ({ run_id: r.run_id, agent_id: r.agent_id, agent_name: r.agent_name })),
      next: 'Call get_findings with each run_id; reviews usually take 10–60 s.',
    };
  },
};
