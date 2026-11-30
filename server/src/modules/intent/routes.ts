import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { IntentDeriveAccepted, IntentDeriveRequest, PrIntentResponse } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { INTENT_DERIVE_RATE_LIMIT_PER_MINUTE } from './constants.js';
import { IntentService } from './service.js';

/**
 * Intent module.
 *   GET  /pulls/:id/intent         → cached intent (null before the first derivation)
 *   POST /pulls/:id/intent/derive  → 202, enqueue one derivation job ({force?})
 */
export default async function intentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new IntentService(app.container, app.log);
  service.registerJobHandler();

  app.get(
    '/pulls/:id/intent',
    { schema: { params: IdParams, response: { 200: PrIntentResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.get(workspaceId, req.params.id);
    },
  );

  // Tight limit: each call can spend one paid model call.
  app.post(
    '/pulls/:id/intent/derive',
    {
      schema: { params: IdParams, body: IntentDeriveRequest.optional(), response: { 202: IntentDeriveAccepted } },
      config: { rateLimit: { max: INTENT_DERIVE_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const accepted = await service.startDerive(workspaceId, req.params.id, req.body?.force ?? false);
      reply.status(202);
      return accepted;
    },
  );
}
