import type { ApiClient } from './api-client.ts';
import type { ApiAgent, PrRef, Repo } from './api-types.ts';
import { ToolError } from './errors.ts';

interface Opts {
  signal?: AbortSignal | undefined;
}

export interface PrRefArgs {
  pr_id?: string | undefined;
  repo?: string | undefined;
  pr_number?: number | undefined;
}

export interface RepoArgs {
  repo?: string | undefined;
  repo_id?: string | undefined;
}

export interface AgentArgs {
  agent_id?: string | undefined;
  agent_name?: string | undefined;
  all?: boolean | undefined;
}

// ---- exactly-one rules (pure) ----------------------------------------------

/** Exactly one of `pr_id` or `repo` + `pr_number`. */
export function assertPrRef(a: PrRefArgs): void {
  const byId = a.pr_id !== undefined;
  const byRepo = a.repo !== undefined || a.pr_number !== undefined;
  if (byId && byRepo) throw new ToolError('Provide either pr_id, or repo + pr_number — not both.');
  if (!byId && !byRepo) throw new ToolError('Provide either pr_id, or repo + pr_number.');
  if (a.repo !== undefined && a.pr_number === undefined) throw new ToolError('repo requires pr_number.');
  if (a.pr_number !== undefined && a.repo === undefined) throw new ToolError('pr_number requires repo.');
}

/** Exactly one of `repo` or `repo_id`. */
export function assertRepoRef(a: RepoArgs): void {
  if (a.repo !== undefined && a.repo_id !== undefined) {
    throw new ToolError('Provide either repo or repo_id — not both.');
  }
  if (a.repo === undefined && a.repo_id === undefined) throw new ToolError('Provide either repo or repo_id.');
}

/** Exactly one of `agent_id`, `agent_name` or `all: true`. */
export function assertAgentSelector(a: AgentArgs): void {
  const n = [a.agent_id !== undefined, a.agent_name !== undefined, a.all === true].filter(Boolean).length;
  if (n !== 1) throw new ToolError('Provide exactly one of agent_id, agent_name, or all: true.');
}

// ---- resolvers (HTTP, read-only) ---------------------------------------------

export interface ResolvedPr {
  id: string;
  /** Known only when the PR was addressed by repo + pr_number. */
  repo?: string;
  number?: number;
}

/**
 * Resolve a PR reference. `repo` + `pr_number` goes through `GET /pulls/lookup`
 * (persisted data only). Never imports a PR and never touches GitHub.
 */
export async function resolvePr(api: ApiClient, a: PrRefArgs, o: Opts = {}): Promise<ResolvedPr> {
  assertPrRef(a);
  if (a.pr_id !== undefined) return { id: a.pr_id };
  const repo = a.repo as string;
  const number = a.pr_number as number;
  try {
    const pr = await api.get<PrRef>('/pulls/lookup', { query: { repo, number }, signal: o.signal });
    return { id: pr.id, repo: pr.repo_full_name, number: pr.number };
  } catch (err) {
    if (err instanceof ToolError && err.code === 'not_found') {
      throw new ToolError(
        `PR ${repo}#${number} is not imported in DevDigest. Import it first (open the repo in DevDigest and sync its pull requests); this tool never imports PRs.`,
        'pr_not_imported',
      );
    }
    throw err;
  }
}

const listNames = (names: string[]) => {
  const shown = names.slice(0, 10).join(', ');
  return names.length > 10 ? `${shown}, … (${names.length} total)` : shown || '(none)';
};

/** Resolve a repo by `full_name` (case-insensitive) or id via `GET /repos`. */
export async function resolveRepo(api: ApiClient, a: RepoArgs, o: Opts = {}): Promise<Repo> {
  assertRepoRef(a);
  const repos = await api.get<Repo[]>('/repos', { signal: o.signal });
  const found =
    a.repo_id !== undefined
      ? repos.find((r) => r.id === a.repo_id)
      : repos.find((r) => r.full_name.toLowerCase() === (a.repo as string).toLowerCase());
  if (!found) {
    throw new ToolError(
      `Repo ${a.repo ?? a.repo_id} not found. Available repos: ${listNames(repos.map((r) => r.full_name))}.`,
      'repo_not_found',
    );
  }
  return found;
}

export type AgentTarget = { agentId: string } | { all: true };

/** Turn an agent selector into the `POST /pulls/:id/review` body. */
export async function resolveAgentTargets(
  api: ApiClient,
  a: AgentArgs,
  o: Opts = {},
): Promise<AgentTarget> {
  assertAgentSelector(a);
  if (a.all === true) return { all: true };
  if (a.agent_id !== undefined) return { agentId: a.agent_id };
  const wanted = (a.agent_name as string).toLowerCase();
  const agents = await api.get<ApiAgent[]>('/agents', { signal: o.signal });
  const matches = agents.filter((x) => x.name.toLowerCase() === wanted);
  if (matches.length === 1) return { agentId: (matches[0] as ApiAgent).id };
  if (matches.length > 1) {
    throw new ToolError(`Agent name "${a.agent_name}" is ambiguous; use agent_id from list_agents.`);
  }
  throw new ToolError(
    `Agent "${a.agent_name}" not found. Available agents: ${listNames(agents.map((x) => x.name))}.`,
    'agent_not_found',
  );
}
