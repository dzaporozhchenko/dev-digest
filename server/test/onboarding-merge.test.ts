import { describe, it, expect } from 'vitest';
import { OnboardingTour } from '@devdigest/shared';
import { summarize } from '../src/modules/onboarding/derive.js';
import { mergeModelOutput } from '../src/modules/onboarding/merge.js';
import type { OnboardingModelOutput } from '../src/modules/onboarding/model-output.js';
import { emptyFacts, emptyGraph, indexState, inputs, ranked } from './helpers/onboarding-fixture.js';

const usage = { provider: 'openai', model: 'm', tokens_in: 1, tokens_out: 2, cost_usd: null };
const ctx = (state = indexState()) => ({ repoId: 'r1', now: new Date('2026-12-13T00:00:00Z'), state, hasClone: true, factsBlockTruncated: false, usage });

const make = (over: Partial<ReturnType<typeof inputs>> = {}) =>
  inputs({
    graph: emptyGraph({ ranked: [ranked('src/a.ts', 1, 3), ranked('src/b.ts', 0.5, 1)] }),
    facts: emptyFacts({
      lockfiles: ['pnpm-lock.yaml'],
      structure: [{ path: 'src', files: 2 }],
      manifests: [{ path: 'package.json', ecosystem: 'node', name: 'x', description: null, deps: [], scripts: { dev: 'x' } }],
      keyFiles: ['package.json'],
    }),
    ...over,
  });

const out = (over: Partial<OnboardingModelOutput> = {}): OnboardingModelOutput => ({
  architecture_md: 'Overview',
  critical_path_notes: [],
  how_to_run: { intro_md: null, step_notes: [] },
  reading_notes: [],
  first_tasks: [],
  ...over,
});

describe('mergeModelOutput', () => {
  it('drops ungrounded paths and keeps fact order (AC-24/25)', () => {
    const d = summarize(make());
    const t = mergeModelOutput(
      d,
      out({
        critical_path_notes: [
          { path: 'src/invented.ts', description: 'nope' },
          { path: 'src/b.ts', description: 'B note' },
        ],
        reading_notes: [
          { path: 'src/b.ts', why: 'second' },
          { path: 'src/a.ts', why: 'first' },
        ],
        how_to_run: { intro_md: 'Intro', step_notes: [{ command: 'rm -rf /', note: 'x' }, { command: 'pnpm dev', note: 'start it' }] },
        first_tasks: [{ title: 'T', scope: 'src/invented.ts', complexity: 'low' }],
      }),
      ctx(),
    );
    expect(OnboardingTour.safeParse(t).success).toBe(true);
    expect(JSON.stringify(t)).not.toContain('invented');
    const [, crit, run, read, tasks] = t.sections;
    expect(crit.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(crit.files.map((f) => f.description_source)).toEqual(['facts', 'model']);
    expect(read.items.map((i) => i.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(read.items[0]?.why).toBe('first');
    expect(run.steps.map((s) => s.command)).toEqual(['pnpm install', 'pnpm dev']);
    expect(run.steps[1]?.note).toBe('start it');
    expect(run.intro_md).toBe('Intro');
    expect(tasks.tasks).toEqual([{ title: 'T', scope: null, complexity: 'low' }]);
  });
  it('keeps at most 3 tasks; valid scopes survive', () => {
    const d = summarize(make());
    const tasks = Array.from({ length: 5 }, (_, i) => ({ title: `t${i}`, scope: i === 0 ? 'src' : i === 1 ? 'src/a.ts' : null, complexity: 'medium' as const }));
    const t = mergeModelOutput(d, out({ first_tasks: tasks }), ctx());
    expect(t.sections[4].tasks).toHaveLength(3);
    expect(t.sections[4].tasks.map((x) => x.scope)).toEqual(['src', 'src/a.ts', null]);
  });
  it('truncates over-long text with an ellipsis (AC-27)', () => {
    const d = summarize(make());
    const t = mergeModelOutput(
      d,
      out({
        architecture_md: 'a'.repeat(10_000),
        critical_path_notes: [{ path: 'src/a.ts', description: 'd'.repeat(1000) }],
        how_to_run: { intro_md: 'i'.repeat(2000), step_notes: [] },
        first_tasks: [{ title: 't'.repeat(500), scope: null, complexity: 'low' }],
      }),
      ctx(),
    );
    const body = t.sections[0].body_md ?? '';
    expect(body.length).toBeLessThanOrEqual(4000);
    expect(body.endsWith('…')).toBe(true);
    expect(t.sections[1].files[0]?.description.length).toBe(240);
    expect(t.sections[2].intro_md?.length).toBe(600);
    expect(t.sections[4].tasks[0]?.title.length).toBe(120);
  });
  it('status complete with full index; degraded with index reasons', () => {
    const full = mergeModelOutput(summarize(make()), out(), ctx());
    expect(full.status).toBe('complete');
    expect(full.reasons).toEqual([]);
    expect(full.usage).toEqual(usage);
    const state = indexState({ status: 'partial' });
    const part = mergeModelOutput(summarize(make({ state })), out(), ctx(state));
    expect(part.status).toBe('degraded');
    expect(part.reasons).toEqual(['index_partial']);
  });
  it('empty overview -> placeholder', () => {
    const t = mergeModelOutput(summarize(make()), out({ architecture_md: '  ' }), ctx());
    expect(t.sections[0].body_md).toBeNull();
  });
});
