import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { ContextDocPaths, SkillImportRequest, SkillInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';
import { SkillsService } from './service.js';
import { IMPORT_BODY_LIMIT, IMPORT_RATE_LIMIT_PER_MINUTE } from './constants.js';

/**
 * Skills module.
 *   GET    /skills                  → list (workspace-scoped, with agent_count)
 *   GET    /skills/:id              → one skill
 *   POST   /skills                  → create (manual, or a confirmed import)
 *   PUT    /skills/:id              → edit / toggle enabled / context_docs (body change bumps version)
 *   DELETE /skills/:id              → delete (agent links cascade)
 *   POST   /skills/import/preview   → parse a .md / .zip upload; persists NOTHING
 */

const UpdateSkillBody = SkillInput.omit({ source: true })
  .partial()
  // Project Context Folder — the full ordered set of attached doc paths.
  .extend({ context_docs: ContextDocPaths.optional() });

export default async function skillsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new SkillsService(app.container);

  app.get('/skills', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId);
  });

  app.get('/skills/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.get(workspaceId, req.params.id);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  });

  app.post('/skills', { schema: { body: SkillInput } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.create(workspaceId, req.body);
    reply.status(201);
    return skill;
  });

  app.put(
    '/skills/:id',
    { schema: { params: IdParams, body: UpdateSkillBody } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const b = req.body;
      const skill = await service.update(workspaceId, req.params.id, {
        ...(b.name !== undefined ? { name: b.name } : {}),
        ...(b.description !== undefined ? { description: b.description } : {}),
        ...(b.type !== undefined ? { type: b.type } : {}),
        ...(b.body !== undefined ? { body: b.body } : {}),
        ...(b.enabled !== undefined ? { enabled: b.enabled } : {}),
        ...(b.context_docs !== undefined ? { contextDocs: b.context_docs } : {}),
      });
      if (!skill) throw new NotFoundError('Skill not found');
      return skill;
    },
  );

  app.delete('/skills/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const ok = await service.delete(workspaceId, req.params.id);
    if (!ok) throw new NotFoundError('Skill not found');
    return { ok: true };
  });

  app.post(
    '/skills/import/preview',
    {
      bodyLimit: IMPORT_BODY_LIMIT,
      schema: { body: SkillImportRequest },
      // Decode + unzip + YAML parse per call: cap it like the other expensive routes.
      config: { rateLimit: { max: IMPORT_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.previewImport(workspaceId, req.body.filename, req.body.content_base64);
    },
  );
}
