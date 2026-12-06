import { getBlastRadius } from './get-blast-radius.ts';
import { getConventions } from './get-conventions.ts';
import { getFindings } from './get-findings.ts';
import { listAgents } from './list-agents.ts';
import { runAgentOnPr } from './run-agent-on-pr.ts';
import type { ToolDef } from './types.ts';

export type { ToolDef, ToolContext } from './types.ts';

/** Fixed order = the order of `tools/list`. */
export const tools: readonly ToolDef[] = [listAgents, runAgentOnPr, getFindings, getConventions, getBlastRadius];
