/**
 * Merge model prose into the fact-decided structure (D6, D21).
 * Facts decide WHICH items exist and their ORDER; ungrounded notes are dropped.
 */
import type { OnboardingTour, TourFirstTasksSection } from '@devdigest/shared';
import {
  ARCHITECTURE_MAX_CHARS,
  INTRO_MAX_CHARS,
  ITEM_TEXT_MAX_CHARS,
  SECTION_TITLES,
  TASKS_MAX,
  TASK_TITLE_MAX_CHARS,
} from './constants.js';
import type { DerivedFacts } from './derive.js';
import { truncate } from './helpers.js';
import type { OnboardingModelOutput } from './model-output.js';
import {
  architectureSection,
  assertTourSize,
  criticalSection,
  frame,
  howToRunSection,
  readingSection,
  type TourContext,
} from './skeleton.js';

const clean = (s: string, max: number): string | null => {
  const t = s.trim();
  return t ? truncate(t, max) : null;
};

/** First note per key wins (keys are trimmed); empty notes are ignored. */
function indexNotes(pairs: Array<[string, string]>): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of pairs) {
    const key = k.trim();
    if (!m.has(key) && v.trim()) m.set(key, v);
  }
  return m;
}

export function mergeModelOutput(d: DerivedFacts, out: OnboardingModelOutput, ctx: TourContext): OnboardingTour {
  const critNotes = indexNotes(out.critical_path_notes.map((n) => [n.path, n.description]));
  const readNotes = indexNotes(out.reading_notes.map((n) => [n.path, n.why]));
  const stepNotes = indexNotes(out.how_to_run.step_notes.map((n) => [n.command, n.note]));

  const tasks: TourFirstTasksSection['tasks'] = [];
  for (const t of out.first_tasks) {
    if (tasks.length >= TASKS_MAX) break;
    const title = clean(t.title, TASK_TITLE_MAX_CHARS);
    if (!title) continue;
    const scope = t.scope?.trim().replace(/\/+$/, '') ?? '';
    const grounded = scope !== '' && (d.groundedPaths.has(scope) || d.groundedDirs.has(scope));
    tasks.push({ title, scope: grounded ? scope : null, complexity: t.complexity });
  }

  const body = clean(out.architecture_md, ARCHITECTURE_MAX_CHARS);
  const intro = out.how_to_run.intro_md ? clean(out.how_to_run.intro_md, INTRO_MAX_CHARS) : null;

  const firstTasks: TourFirstTasksSection = {
    kind: 'first_tasks',
    title: SECTION_TITLES.firstTasks,
    origin: tasks.length > 0 ? 'model' : 'placeholder',
    placeholder: tasks.length > 0 ? null : 'The model proposed no starter tasks.',
    tasks,
  };

  const tour = frame(d, ctx, d.indexReasons.length === 0 ? 'complete' : 'degraded', d.indexReasons, [
    architectureSection(d, body, 'The model returned no overview text.'),
    criticalSection(d, (p, fallback) => {
      const n = clean(critNotes.get(p) ?? '', ITEM_TEXT_MAX_CHARS);
      return n ? { description: n, source: 'model' } : { description: fallback, source: 'facts' };
    }),
    howToRunSection(d, intro, (cmd) => clean(stepNotes.get(cmd) ?? '', ITEM_TEXT_MAX_CHARS)),
    readingSection(d, (p, fallback) => {
      const n = clean(readNotes.get(p) ?? '', ITEM_TEXT_MAX_CHARS);
      return n ? { why: n, source: 'model' } : { why: fallback, source: 'facts' };
    }),
    firstTasks,
  ]);
  assertTourSize(tour);
  return tour;
}
