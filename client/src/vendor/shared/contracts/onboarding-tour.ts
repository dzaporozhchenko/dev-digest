import { z } from 'zod';

/**
 * Onboarding Tour (`GET /repos/:id/onboarding`, `POST /repos/:id/onboarding/generate`).
 * New contract — the older `Onboarding*` shapes in `knowledge.ts` are untouched.
 */

export const OnboardingReason = z.enum([
  'no_clone',
  'index_missing',
  'index_partial',
  'index_failed',
  'index_disabled',
  'llm_unconfigured',
  'llm_failed',
  'llm_invalid',
]);
export type OnboardingReason = z.infer<typeof OnboardingReason>;

export const OnboardingTourStatus = z.enum(['complete', 'degraded', 'skeleton']);
export type OnboardingTourStatus = z.infer<typeof OnboardingTourStatus>;

const SectionOrigin = z.enum(['model', 'facts', 'placeholder']);

const sectionCommon = {
  title: z.string(),
  origin: SectionOrigin,
  placeholder: z.string().nullable(),
};

export const TourArchitectureSection = z.object({
  kind: z.literal('architecture_overview'),
  ...sectionCommon,
  body_md: z.string().nullable(),
  diagram: z
    .object({
      nodes: z.array(z.object({ id: z.string(), label: z.string(), files: z.number() })),
      edges: z.array(z.object({ from: z.string(), to: z.string(), weight: z.number() })),
      truncated: z.boolean(),
    })
    .nullable(),
});
export type TourArchitectureSection = z.infer<typeof TourArchitectureSection>;

export const TourCriticalPathsSection = z.object({
  kind: z.literal('critical_paths'),
  ...sectionCommon,
  files: z.array(
    z.object({
      path: z.string(),
      description: z.string(),
      description_source: z.enum(['model', 'facts']),
    }),
  ),
});
export type TourCriticalPathsSection = z.infer<typeof TourCriticalPathsSection>;

export const TourHowToRunSection = z.object({
  kind: z.literal('how_to_run'),
  ...sectionCommon,
  intro_md: z.string().nullable(),
  steps: z.array(
    z.object({
      command: z.string(),
      note: z.string().nullable(),
      source_file: z.string().nullable(),
    }),
  ),
});
export type TourHowToRunSection = z.infer<typeof TourHowToRunSection>;

export const TourGuidedReadingSection = z.object({
  kind: z.literal('guided_reading'),
  ...sectionCommon,
  basis: z.enum(['import_graph', 'key_files', 'none']),
  items: z.array(
    z.object({
      path: z.string(),
      why: z.string(),
      why_source: z.enum(['model', 'facts']),
      score: z.number().nullable(),
    }),
  ),
});
export type TourGuidedReadingSection = z.infer<typeof TourGuidedReadingSection>;

export const TourFirstTasksSection = z.object({
  kind: z.literal('first_tasks'),
  ...sectionCommon,
  tasks: z.array(
    z.object({
      title: z.string(),
      scope: z.string().nullable(),
      complexity: z.enum(['low', 'medium']),
    }),
  ),
});
export type TourFirstTasksSection = z.infer<typeof TourFirstTasksSection>;

export const OnboardingTour = z.object({
  schema_version: z.literal(1),
  repo_id: z.string(),
  status: OnboardingTourStatus,
  reasons: z.array(OnboardingReason),
  generated_at: z.string(),
  built_from: z.object({
    commit_sha: z.string().nullable(),
    indexer_version: z.number().nullable(),
    index_status: z.enum(['full', 'partial', 'degraded', 'failed', 'missing']),
    files_indexed: z.number(),
    has_clone: z.boolean(),
  }),
  usage: z
    .object({
      provider: z.string(),
      model: z.string(),
      tokens_in: z.number(),
      tokens_out: z.number(),
      cost_usd: z.number().nullable(),
    })
    .nullable(),
  facts_summary: z.object({
    stack: z.array(z.string()),
    structure: z.array(z.object({ dir: z.string(), files: z.number() })),
    routes_total: z.number(),
    routes_listed: z.number(),
    scripts_total: z.number(),
    key_files: z.array(z.string()),
    truncated: z.boolean(),
  }),
  /** Fixed order: architecture, critical paths, how to run, guided reading, first tasks. */
  sections: z.tuple([
    TourArchitectureSection,
    TourCriticalPathsSection,
    TourHowToRunSection,
    TourGuidedReadingSection,
    TourFirstTasksSection,
  ]),
});
export type OnboardingTour = z.infer<typeof OnboardingTour>;

export const OnboardingTourState = z.object({
  state: z.enum(['none', 'generating', 'ready']),
  job: z
    .object({
      id: z.string(),
      status: z.enum(['queued', 'running']),
      started_at: z.string().nullable(),
    })
    .nullable(),
  tour: OnboardingTour.nullable(),
  stale: z.boolean(),
  /** Most recent attempt that did NOT replace the tour. */
  last_attempt: z
    .object({
      at: z.string(),
      outcome: z.enum(['skeleton_kept_previous', 'failed']),
      reason: OnboardingReason.nullable(),
      message: z.string().nullable(),
    })
    .nullable(),
});
export type OnboardingTourState = z.infer<typeof OnboardingTourState>;

export const OnboardingGenerateAccepted = z.object({
  job_id: z.string(),
  status: z.enum(['queued', 'running']),
});
export type OnboardingGenerateAccepted = z.infer<typeof OnboardingGenerateAccepted>;
