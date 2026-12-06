import { z } from 'zod';
import { parseArgs } from '../format.ts';
import { ToolError } from '../errors.ts';
import { assertPrRef } from '../resolve.ts';
import { PR_REF_PROPERTIES, type ToolDef } from './types.ts';

const Args = z.strictObject({
  pr_id: z.guid().optional(),
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).optional(),
  pr_number: z.number().int().min(1).optional(),
  files: z.array(z.string().min(1).max(500)).max(200).optional(),
});

/**
 * Stub: blast radius is planned for M4 (repo-intel). Validates input, makes NO HTTP
 * call, and answers `isError` so a model never mistakes it for an empty result.
 * No `outputSchema` — the future result shape is not frozen here.
 */
export const getBlastRadius: ToolDef = {
  name: 'get_blast_radius',
  title: 'Get PR blast radius (not implemented)',
  description:
    'NOT IMPLEMENTED YET (milestone M4): will report which code a PR\'s changed files can affect. Currently always returns an error. ' +
    'Select the PR by pr_id, or repo + pr_number; optionally pass files (changed paths).',
  inputSchema: {
    type: 'object',
    properties: {
      ...PR_REF_PROPERTIES,
      files: {
        type: 'array',
        items: { type: 'string', maxLength: 500 },
        maxItems: 200,
        description: 'Changed file paths to analyse (optional).',
      },
    },
    additionalProperties: false,
  },
  annotations: {
    title: 'Get PR blast radius (not implemented)',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  async run(rawArgs) {
    const args = parseArgs(Args, rawArgs);
    assertPrRef(args);
    throw new ToolError(
      'not_implemented: blast radius is planned for milestone M4 (reads repo-intel). Use get_findings or read callers manually for now.',
      'not_implemented',
    );
  },
};
