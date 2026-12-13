import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { OnboardingGenerateAccepted, OnboardingTourState } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { OnboardingService } from './service.js';

/**
 * Onboarding Tour module.
 *   POST /repos/:id/onboarding/generate → 202, enqueue one generation (or return the in-flight one)
 *   GET  /repos/:id/onboarding          → stored tour + generation state
 */
export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new OnboardingService(app.container, undefined, app.log);
  service.registerJobHandler();

  app.post(
    '/repos/:id/onboarding/generate',
    { schema: { params: IdParams, response: { 202: OnboardingGenerateAccepted } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const accepted = await service.start(workspaceId, req.params.id);
      reply.status(202);
      return accepted;
    },
  );

  app.get(
    '/repos/:id/onboarding',
    { schema: { params: IdParams, response: { 200: OnboardingTourState } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getState(workspaceId, req.params.id);
    },
  );
}
