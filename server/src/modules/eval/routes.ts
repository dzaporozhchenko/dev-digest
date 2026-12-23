import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AgentEvalCase,
  AgentEvalCaseInput,
  EvalCaseDraft,
  EvalOverview,
  EvalRunDetail,
  EvalRunStarted,
  EvalRunSummary,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EvalService } from './service.js';
import { EvalRunner } from './runner.js';

/**
 *   GET    /findings/:id/eval-draft   draft case from an accepted/dismissed finding (no write)
 *   GET    /agents/:id/eval-cases     POST  create case
 *   PUT    /eval-cases/:id            DELETE /eval-cases/:id
 *   POST   /agents/:id/eval-runs      (202) · GET /agents/:id/eval-runs
 *   GET    /eval-runs/:id             run detail with per-case results
 *   GET    /eval/overview             dashboard
 */
export default async function evalRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new EvalService(app.container);
  const runner = new EvalRunner(app.container, service.repo);
  runner.register();

  app.get('/findings/:id/eval-draft', { schema: { params: IdParams, response: { 200: EvalCaseDraft } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.draft(workspaceId, req.params.id);
  });

  app.get('/agents/:id/eval-cases', { schema: { params: IdParams, response: { 200: z.array(AgentEvalCase) } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listCases(workspaceId, req.params.id);
  });

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: AgentEvalCaseInput, response: { 201: AgentEvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      reply.status(201);
      return service.createCase(workspaceId, req.params.id, req.body);
    },
  );

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: AgentEvalCaseInput, response: { 200: AgentEvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.updateCase(workspaceId, req.params.id, req.body);
    },
  );

  app.delete(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: z.object({ deleted: z.string() }) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      await service.deleteCase(workspaceId, req.params.id);
      return { deleted: req.params.id };
    },
  );

  app.post('/agents/:id/eval-runs', { schema: { params: IdParams, response: { 202: EvalRunStarted } } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const started = await runner.start(workspaceId, req.params.id);
    reply.status(202);
    return started;
  });

  app.get('/agents/:id/eval-runs', { schema: { params: IdParams, response: { 200: z.array(EvalRunSummary) } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listRuns(workspaceId, req.params.id);
  });

  app.get('/eval-runs/:id', { schema: { params: IdParams, response: { 200: EvalRunDetail } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.getRun(workspaceId, req.params.id);
  });

  app.get('/eval/overview', { schema: { response: { 200: EvalOverview } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.overview(workspaceId);
  });
}

export { EvalRunner };
