import { z } from 'zod';

/**
 * Internal boundary: LLM -> server. Deliberately NO `.max()` — over-long text is
 * truncated by `merge.ts` (D21 / AC-27), never rejected.
 */
export const OnboardingModelOutput = z.object({
  architecture_md: z.string(),
  critical_path_notes: z.array(z.object({ path: z.string(), description: z.string() })),
  how_to_run: z.object({
    intro_md: z.string().nullable(),
    step_notes: z.array(z.object({ command: z.string(), note: z.string() })),
  }),
  reading_notes: z.array(z.object({ path: z.string(), why: z.string() })),
  first_tasks: z.array(
    z.object({
      title: z.string(),
      scope: z.string().nullable(),
      complexity: z.enum(['low', 'medium']),
    }),
  ),
});
export type OnboardingModelOutput = z.infer<typeof OnboardingModelOutput>;
