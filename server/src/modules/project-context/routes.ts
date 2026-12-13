import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CONTEXT_DOC_PATH_MAX } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ProjectContextService } from './service.js';

/**
 * Project Context Folder (read-only over the repo checkout).
 *   GET /repos/:id/context-docs                → markdown docs under the context globs
 *   GET /repos/:id/context-docs/content?path=  → one doc's text (preview)
 *
 * Attaching docs is part of the agent / skill config: `PUT /agents/:id` and
 * `PUT /skills/:id` accept `context_docs` (ordered repo-relative paths).
 */
const ContentQuery = z.object({ path: z.string().min(1).max(CONTEXT_DOC_PATH_MAX) });

export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ProjectContextService(app.container);

  app.get('/repos/:id/context-docs', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId, req.params.id);
  });

  app.get(
    '/repos/:id/context-docs/content',
    { schema: { params: IdParams, querystring: ContentQuery } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.content(workspaceId, req.params.id, req.query.path);
    },
  );
}
