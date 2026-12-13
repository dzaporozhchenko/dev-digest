import type { Container } from '../../platform/container.js';
import type {
  Agent,
  AgentSkill,
  AgentVersion,
  CiFailOn,
  ModelInfo,
  Provider,
  ReviewStrategy,
  SkillType,
} from '@devdigest/shared';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { AgentsRepository, type SkillLinkInput } from './repository.js';
import { toAgentDto, toAgentVersionDto } from './helpers.js';

/**
 * A2 — agents service. Business logic for the Agents tab + Agent Editor.
 * Provider/model selection uses the LLM adapter's dynamic model list.
 *
 * An Agent = provider + model + system_prompt + linked skills + output_schema +
 * enabled. Config changes are versioned via `agent_versions` (repository).
 */

// Re-exported for backwards compatibility; implementation lives in ./helpers.
export { toAgentDto } from './helpers.js';

export interface CreateAgentInput {
  name: string;
  description?: string;
  provider: Provider;
  model: string;
  system_prompt: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  ci_fail_on?: CiFailOn;
  repo_intel?: boolean;
  enabled?: boolean;
}

export interface UpdateAgentInput {
  name?: string;
  description?: string;
  provider?: Provider;
  model?: string;
  system_prompt?: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  ci_fail_on?: CiFailOn;
  repo_intel?: boolean;
  enabled?: boolean;
  /** Ordered repo-relative markdown paths (Project Context Folder). */
  context_docs?: string[];
}

export class AgentsService {
  private repo: AgentsRepository;

  constructor(private container: Container) {
    this.repo = new AgentsRepository(container.db);
  }

  async list(workspaceId: string): Promise<Agent[]> {
    const [rows, counts] = await Promise.all([
      this.repo.list(workspaceId),
      this.repo.activeSkillCounts(workspaceId),
    ]);
    return rows.map((r) => ({ ...toAgentDto(r), skill_count: counts.get(r.id) ?? 0 }));
  }

  async get(workspaceId: string, id: string): Promise<Agent | undefined> {
    const row = await this.repo.getById(workspaceId, id);
    return row ? toAgentDto(row) : undefined;
  }

  /** Delete an agent (and its versions/skill-links, via cascade). */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.deleteById(workspaceId, id);
  }

  async create(workspaceId: string, input: CreateAgentInput, userId?: string): Promise<Agent> {
    const row = await this.repo.insert({
      workspaceId,
      name: input.name,
      description: input.description,
      provider: input.provider,
      model: input.model,
      systemPrompt: input.system_prompt,
      outputSchema: input.output_schema,
      ...(input.strategy !== undefined ? { strategy: input.strategy } : {}),
      ...(input.ci_fail_on !== undefined ? { ciFailOn: input.ci_fail_on } : {}),
      ...(input.repo_intel !== undefined ? { repoIntel: input.repo_intel } : {}),
      enabled: input.enabled,
      createdBy: userId ?? null,
    });
    return toAgentDto(row);
  }

  async update(
    workspaceId: string,
    id: string,
    patch: UpdateAgentInput,
  ): Promise<Agent | undefined> {
    const row = await this.repo.update(workspaceId, id, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.system_prompt !== undefined ? { systemPrompt: patch.system_prompt } : {}),
      ...(patch.output_schema !== undefined ? { outputSchema: patch.output_schema } : {}),
      ...(patch.strategy !== undefined ? { strategy: patch.strategy } : {}),
      ...(patch.ci_fail_on !== undefined ? { ciFailOn: patch.ci_fail_on } : {}),
      ...(patch.repo_intel !== undefined ? { repoIntel: patch.repo_intel } : {}),
      ...(patch.context_docs !== undefined ? { contextDocs: patch.context_docs } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    });
    return row ? toAgentDto(row) : undefined;
  }

  /**
   * Config history for an agent, newest version first. Workspace-scoped: returns
   * undefined when the agent isn't in this workspace (the route maps that to 404)
   * so version snapshots can't be read across tenants.
   */
  async listVersions(workspaceId: string, agentId: string): Promise<AgentVersion[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    const rows = await this.repo.listVersions(agentId);
    return rows.map(toAgentVersionDto);
  }

  /**
   * A single config snapshot for an agent. Returns undefined when the agent isn't
   * in this workspace OR that version was never recorded (route → 404).
   */
  async getVersion(
    workspaceId: string,
    agentId: string,
    version: number,
  ): Promise<AgentVersion | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    const row = await this.repo.getVersion(agentId, version);
    return row ? toAgentVersionDto(row) : undefined;
  }

  /**
   * Linked skills for an agent (ordered). AgentSkill is a superset of the older
   * AgentSkillLink shape, so existing callers keep working.
   */
  async skillLinks(agentId: string): Promise<AgentSkill[]> {
    const links = await this.repo.linkedSkills(agentId);
    return links.map((l) => ({
      agent_id: agentId,
      skill_id: l.skill.id,
      order: l.order,
      enabled: l.enabled,
      name: l.skill.name,
      description: l.skill.description,
      type: l.skill.type as SkillType,
      skill_enabled: l.skill.enabled,
    }));
  }

  /**
   * Replace the agent's whole skill set in the given order (order = index), with
   * a per-agent on/off for each. Bumps the agent version when the set that
   * reaches the prompt changes.
   */
  async setSkills(
    workspaceId: string,
    agentId: string,
    links: SkillLinkInput[],
  ): Promise<AgentSkill[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    const ids = links.map((l) => l.skillId);
    if (new Set(ids).size !== ids.length) throw new ValidationError('A skill is listed twice');
    await this.assertSkillsInWorkspace(workspaceId, ids);
    await this.withVersionBump(workspaceId, agentId, () => this.repo.setSkills(agentId, links));
    return this.skillLinks(agentId);
  }

  /** Link a single skill (append or set order) — additive to existing links. */
  async linkSkill(
    workspaceId: string,
    agentId: string,
    skillId: string,
    order?: number,
  ): Promise<AgentSkill[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    await this.assertSkillsInWorkspace(workspaceId, [skillId]);
    const existing = await this.repo.linkedSkills(agentId);
    const resolvedOrder = order ?? existing.length;
    await this.withVersionBump(workspaceId, agentId, () =>
      this.repo.linkSkill(agentId, skillId, resolvedOrder),
    );
    return this.skillLinks(agentId);
  }

  /** Turn one linked skill on/off for this agent only. */
  async setSkillEnabled(
    workspaceId: string,
    agentId: string,
    skillId: string,
    enabled: boolean,
  ): Promise<AgentSkill[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    let found = false;
    await this.withVersionBump(workspaceId, agentId, async () => {
      found = await this.repo.setLinkEnabled(agentId, skillId, enabled);
    });
    if (!found) throw new NotFoundError('Skill is not linked to this agent');
    return this.skillLinks(agentId);
  }

  /** Detach a skill from the agent. */
  async unlinkSkill(
    workspaceId: string,
    agentId: string,
    skillId: string,
  ): Promise<AgentSkill[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    await this.withVersionBump(workspaceId, agentId, () =>
      this.repo.unlinkSkill(agentId, skillId),
    );
    return this.skillLinks(agentId);
  }

  private async assertSkillsInWorkspace(workspaceId: string, ids: string[]): Promise<void> {
    const found = await this.repo.skillIdsInWorkspace(workspaceId, ids);
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length > 0) throw new NotFoundError('Skill not found', { skill_ids: missing });
  }

  /** Run a link mutation; bump the agent version if the active skill list changed. */
  private async withVersionBump(
    workspaceId: string,
    agentId: string,
    mutate: () => Promise<void>,
  ): Promise<void> {
    const before = (await this.repo.skillIdsForAgent(agentId)).join(',');
    await mutate();
    const after = (await this.repo.skillIdsForAgent(agentId)).join(',');
    if (before !== after) await this.repo.bumpVersion(workspaceId, agentId);
  }

  /**
   * Dynamic model list from the provider adapter's /models. Degrades gracefully
   * to [] if the provider key is not configured (the editor still renders).
   */
  async listModels(provider: Provider): Promise<ModelInfo[]> {
    try {
      const llm = await this.container.llm(provider);
      return await llm.listModels();
    } catch {
      return [];
    }
  }
}
