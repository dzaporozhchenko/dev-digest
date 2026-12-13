/** Deterministic tour built from facts only (no model). Also the base `merge.ts` fills. */
import type {
  OnboardingReason,
  OnboardingTour,
  TourArchitectureSection,
  TourCriticalPathsSection,
  TourFirstTasksSection,
  TourGuidedReadingSection,
  TourHowToRunSection,
} from '@devdigest/shared';
import type { IndexState } from '../repo-intel/types.js';
import { SECTION_TITLES, TOUR_MAX_BYTES } from './constants.js';
import type { DerivedFacts } from './derive.js';

export type TourUsage = NonNullable<OnboardingTour['usage']>;

export interface TourContext {
  repoId: string;
  now: Date;
  state: IndexState | null;
  hasClone: boolean;
  /** The facts block sent to the model was trimmed (m7); OR-ed with derive caps. */
  factsBlockTruncated: boolean;
  usage: TourUsage | null;
}

const REASON_TEXT: Record<OnboardingReason, string> = {
  no_clone: 'the repository is not cloned',
  index_missing: 'the repository is not indexed',
  index_partial: 'the index is partial',
  index_failed: 'the last index run failed',
  index_disabled: 'repo intelligence is disabled',
  llm_unconfigured: 'no model provider is configured',
  llm_failed: 'the model call failed',
  llm_invalid: 'the model returned invalid output',
};

/** What the user should do next, per model reason — never "configure" when a model is set. */
const NEXT_STEP: Partial<Record<OnboardingReason, string>> = {
  llm_unconfigured: 'Configure a provider in Settings and Regenerate.',
  llm_failed: 'Regenerate to retry; if it keeps failing, check the provider in Settings.',
  llm_invalid: 'The reply was incomplete or malformed — Regenerate, or pick another model in Settings → Feature Models.',
};

export class TourTooLargeError extends Error {
  constructor(bytes: number) {
    super(`Onboarding tour is ${bytes} bytes (max ${TOUR_MAX_BYTES})`);
    this.name = 'TourTooLargeError';
  }
}

export function assertTourSize(tour: OnboardingTour): void {
  const bytes = Buffer.byteLength(JSON.stringify(tour), 'utf8');
  if (bytes > TOUR_MAX_BYTES) throw new TourTooLargeError(bytes);
}

export function frame(
  d: DerivedFacts,
  ctx: TourContext,
  status: OnboardingTour['status'],
  reasons: OnboardingReason[],
  sections: OnboardingTour['sections'],
): OnboardingTour {
  const s = ctx.state;
  const synth = s?.degradedReason === 'no_data';
  return {
    schema_version: 1,
    repo_id: ctx.repoId,
    status,
    reasons,
    generated_at: ctx.now.toISOString(),
    built_from: {
      commit_sha: s && s.lastIndexedSha ? s.lastIndexedSha : null,
      indexer_version: s && !synth ? s.indexerVersion : null,
      index_status: d.indexStatus,
      files_indexed: s?.filesIndexed ?? 0,
      has_clone: ctx.hasClone,
    },
    usage: ctx.usage,
    facts_summary: {
      stack: d.stack,
      structure: d.structure,
      routes_total: d.routes.total,
      routes_listed: d.routes.listed.length,
      scripts_total: d.scripts.total,
      key_files: d.keyFiles,
      truncated: d.truncated || ctx.factsBlockTruncated,
    },
    sections,
  };
}

/** Sections whose content is purely factual (shared by skeleton and merge). */
export function architectureSection(d: DerivedFacts, body: string | null, reason: string | null): TourArchitectureSection {
  return {
    kind: 'architecture_overview',
    title: SECTION_TITLES.architecture,
    origin: body ? 'model' : d.diagram ? 'facts' : 'placeholder',
    placeholder: body ? null : reason ?? (d.diagram ? null : 'No import graph available'),
    body_md: body,
    diagram: d.diagram,
  };
}

export function criticalSection(
  d: DerivedFacts,
  describe: (path: string, fallback: string) => { description: string; source: 'model' | 'facts' },
): TourCriticalPathsSection {
  const files = d.critical.map((c) => {
    const r = describe(c.path, c.description);
    return { path: c.path, description: r.description, description_source: r.source };
  });
  return {
    kind: 'critical_paths',
    title: SECTION_TITLES.criticalPaths,
    origin: files.length === 0 ? 'placeholder' : files.some((f) => f.description_source === 'model') ? 'model' : 'facts',
    placeholder: files.length === 0 ? 'No ranked files found' : null,
    files,
  };
}

export function howToRunSection(
  d: DerivedFacts,
  intro: string | null,
  noteFor: (command: string) => string | null,
): TourHowToRunSection {
  const steps = d.runSteps.map((s) => ({ command: s.command, note: noteFor(s.command), source_file: s.source_file }));
  const model = intro !== null || steps.some((s) => s.note !== null);
  return {
    kind: 'how_to_run',
    title: SECTION_TITLES.howToRun,
    origin: steps.length === 0 ? 'placeholder' : model ? 'model' : 'facts',
    placeholder: steps.length === 0 ? 'No scripts or manifests found' : null,
    intro_md: intro,
    steps,
  };
}

export function readingSection(
  d: DerivedFacts,
  describe: (path: string, fallback: string) => { why: string; source: 'model' | 'facts' },
): TourGuidedReadingSection {
  const items = d.reading.items.map((i) => {
    const r = describe(i.path, i.why);
    return { path: i.path, why: r.why, why_source: r.source, score: i.score };
  });
  return {
    kind: 'guided_reading',
    title: SECTION_TITLES.guidedReading,
    origin: items.length === 0 ? 'placeholder' : items.some((i) => i.why_source === 'model') ? 'model' : 'facts',
    placeholder: items.length === 0 ? 'No import graph or key files found' : null,
    basis: d.reading.basis,
    items,
  };
}

export function reasonText(reasons: OnboardingReason[]): string {
  const llm = reasons.find((r) => r.startsWith('llm_'));
  return REASON_TEXT[(llm ?? reasons[0]) as OnboardingReason] ?? 'the model was not used';
}

/** `reasons` = index reasons followed by the LLM reason (if any). */
export function buildSkeleton(d: DerivedFacts, llmReason: Extract<OnboardingReason, `llm_${string}`> | null, ctx: TourContext): OnboardingTour {
  const reasons: OnboardingReason[] = [...d.indexReasons, ...(llmReason ? [llmReason] : [])];
  const why = reasonText(llmReason ? [llmReason] : reasons);
  const next = (llmReason && NEXT_STEP[llmReason]) ?? 'Regenerate to try again.';
  const prose = `Needs the model — ${why}. ${next}`;
  const tasks: TourFirstTasksSection = {
    kind: 'first_tasks',
    title: SECTION_TITLES.firstTasks,
    origin: 'placeholder',
    placeholder: prose,
    tasks: [],
  };
  const tour = frame(d, { ...ctx, usage: null }, 'skeleton', reasons, [
    architectureSection(d, null, prose),
    criticalSection(d, (_p, fallback) => ({ description: fallback, source: 'facts' })),
    howToRunSection(d, null, () => null),
    readingSection(d, (_p, fallback) => ({ why: fallback, source: 'facts' })),
    tasks,
  ]);
  assertTourSize(tour);
  return tour;
}
