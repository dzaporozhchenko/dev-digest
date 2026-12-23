import { pgTable, uuid, text, integer, jsonb, timestamp, doublePrecision, unique, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { now } from './_shared';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { agents } from './agents';
import { findings } from './reviews';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    // Agent-owned cases (L08 eval pipeline): owner_kind='agent', owner_id=agent_id.
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'cascade' }),
    sourceFindingId: uuid('source_finding_id')
      .unique()
      .references(() => findings.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta'),
    expectedOutput: jsonb('expected_output'),
    notes: text('notes'),
    createdAt: now(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique('eval_cases_agent_name_uq').on(t.agentId, t.name)],
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['queued', 'running', 'done', 'partial', 'failed'] })
      .notNull()
      .default('queued'),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    // Frozen snapshot of what ran.
    agentVersion: integer('agent_version').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    datasetVersion: text('dataset_version').notNull(),
    configSnapshot: jsonb('config_snapshot').notNull(),
    casesSnapshot: jsonb('cases_snapshot').notNull(),
    casesTotal: integer('cases_total').notNull().default(0),
    casesCompleted: integer('cases_completed').notNull().default(0),
    casesErrored: integer('cases_errored').notNull().default(0),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationRate: doublePrecision('citation_rate'),
    invalidCitations: integer('invalid_citations').notNull().default(0),
    unlabeledFindings: integer('unlabeled_findings').notNull().default(0),
    passed: integer('passed').notNull().default(0),
    costUsd: doublePrecision('cost_usd'),
  },
  (t) => [
    // One active run per agent.
    uniqueIndex('eval_runs_active_uq')
      .on(t.agentId)
      .where(sql`${t.status} IN ('queued','running')`),
    index('eval_runs_ws_started_idx').on(t.workspaceId, t.startedAt.desc()),
  ],
);

export const evalRunResults = pgTable('eval_run_results', {
  id: uuid('id').primaryKey().defaultRandom(),
  runId: uuid('run_id')
    .notNull()
    .references(() => evalRuns.id, { onDelete: 'cascade' }),
  // No FK: results outlive a deleted case (AC-14).
  caseId: uuid('case_id').notNull(),
  status: text('status', { enum: ['done', 'error'] }).notNull(),
  error: text('error'),
  mustFindTotal: integer('must_find_total').notNull().default(0),
  mustFindMatched: integer('must_find_matched').notNull().default(0),
  violations: integer('violations').notNull().default(0),
  findingsCount: integer('findings_count').notNull().default(0),
  detail: jsonb('detail'),
  durationMs: integer('duration_ms'),
  costUsd: doublePrecision('cost_usd'),
});

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
