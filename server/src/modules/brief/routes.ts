import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrBriefGenerateAccepted, PrBriefState } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { RATE_LIMIT_PER_MINUTE } from './constants.js';
import { BriefService } from './service.js';

/**
 * PR Brief module.
 *   POST /pulls/:id/brief/generate → 202, enqueue one generation (or return the in-flight one)
 *   GET  /pulls/:id/brief          → stored brief + generation state
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new BriefService(app.container, undefined, app.log);
  service.registerJobHandler();

  app.post(
    '/pulls/:id/brief/generate',
    {
      schema: { params: IdParams, response: { 202: PrBriefGenerateAccepted } },
      // Each call can spend one paid model call; keyed per workspace, not per IP.
      config: {
        rateLimit: {
          max: RATE_LIMIT_PER_MINUTE,
          timeWindow: '1 minute',
          keyGenerator: async (req: FastifyRequest) => (await getContext(app.container, req)).workspaceId,
        },
      },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const accepted = await service.start(workspaceId, req.params.id);
      reply.status(202);
      return accepted;
    },
  );

  app.get(
    '/pulls/:id/brief',
    { schema: { params: IdParams, response: { 200: PrBriefState } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getState(workspaceId, req.params.id);
    },
  );
}
