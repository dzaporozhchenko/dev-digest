import type { Container } from '../../platform/container.js';
import type { SkillDetail, SkillImportPreview, SkillInput } from '@devdigest/shared';
import { ValidationError } from '../../platform/errors.js';
import { SkillsRepository, type UpdateSkill } from './repository.js';
import { decodedBase64Length, isUniqueViolation, toSkillDto } from './helpers.js';
import { parseSkillUpload } from './import.js';
import { IMPORT_MAX_BYTES } from './constants.js';

/**
 * Skills service — the Skills page (list / create / edit / toggle / delete) and
 * the import preview. The DB is the source of truth; linking a skill to an
 * agent is the agents module's job (`/agents/:id/skills`).
 */
export class SkillsService {
  private repo: SkillsRepository;

  constructor(container: Container) {
    this.repo = new SkillsRepository(container.db);
  }

  async list(workspaceId: string): Promise<SkillDetail[]> {
    return (await this.repo.list(workspaceId)).map(toSkillDto);
  }

  async get(workspaceId: string, id: string): Promise<SkillDetail | undefined> {
    const row = await this.repo.getById(workspaceId, id);
    return row ? toSkillDto(row) : undefined;
  }

  async create(workspaceId: string, input: SkillInput): Promise<SkillDetail> {
    try {
      const row = await this.repo.insert({
        workspaceId,
        name: input.name,
        description: input.description,
        type: input.type,
        source: input.source ?? 'manual',
        body: input.body,
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      });
      return toSkillDto({ skill: row, agentCount: 0 });
    } catch (err) {
      throw this.mapDuplicate(err, input.name);
    }
  }

  async update(
    workspaceId: string,
    id: string,
    patch: UpdateSkill,
  ): Promise<SkillDetail | undefined> {
    try {
      const row = await this.repo.update(workspaceId, id, patch);
      if (!row) return undefined;
      return this.get(workspaceId, id);
    } catch (err) {
      throw this.mapDuplicate(err, patch.name ?? '');
    }
  }

  async delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.deleteById(workspaceId, id);
  }

  /**
   * Parse an upload into a preview. Nothing is stored: the client shows the
   * preview and saves through `create` only after the user confirms.
   */
  async previewImport(
    workspaceId: string,
    filename: string,
    contentBase64: string,
  ): Promise<SkillImportPreview> {
    // Reject oversized uploads from the base64 length alone, before allocating
    // the decoded buffer (parseSkillUpload re-checks the exact decoded size).
    if (decodedBase64Length(contentBase64) > IMPORT_MAX_BYTES) {
      throw new ValidationError(`The upload is larger than ${IMPORT_MAX_BYTES / 1024 / 1024} MB`);
    }
    const bytes = new Uint8Array(Buffer.from(contentBase64, 'base64'));
    const preview = parseSkillUpload(filename, bytes);
    if (await this.repo.getByName(workspaceId, preview.name)) {
      preview.warnings.push(
        `A skill named "${preview.name}" already exists — rename this one before saving.`,
      );
    }
    return preview;
  }

  private mapDuplicate(err: unknown, name: string): unknown {
    return isUniqueViolation(err)
      ? new ValidationError(`A skill named "${name}" already exists`)
      : err;
  }
}
