import { describe, it, expect } from 'vitest';
import { OnboardingTour } from '@devdigest/shared';
import { summarize } from '../src/modules/onboarding/derive.js';
import { buildSkeleton } from '../src/modules/onboarding/skeleton.js';
import { classifyLlmError, truncate } from '../src/modules/onboarding/helpers.js';
import { emptyFacts, emptyGraph, indexState, inputs, ranked } from './helpers/onboarding-fixture.js';

const ctx = (state = indexState()) => ({ repoId: 'r1', now: new Date('2026-12-13T00:00:00Z'), state, hasClone: true, factsBlockTruncated: false, usage: null });

const rich = () =>
  inputs({
    graph: emptyGraph({
      ranked: [ranked('src/a.ts', 1, 3), ranked('src/b.ts', 0.5, 1)],
      moduleGraph: { nodes: [{ id: 'src', rank: 1, files: 2 }], edges: [], truncated: false },
    }),
    facts: emptyFacts({ lockfiles: ['pnpm-lock.yaml'], keyFiles: ['README.md'] }),
  });

describe('buildSkeleton', () => {
  it('next step matches the model reason: only llm_unconfigured asks to configure a provider', () => {
    const d = summarize(rich());
    const tasksFor = (r: 'llm_invalid' | 'llm_failed') => buildSkeleton(d, r, ctx()).sections[4].placeholder ?? '';
    expect(tasksFor('llm_invalid')).toBe(
      'Needs the model — the model returned invalid output. The reply was incomplete or malformed — Regenerate, or pick another model in Settings → Feature Models.',
    );
    expect(tasksFor('llm_failed')).toMatch(/^Needs the model — the model call failed\. Regenerate to retry/);
    expect(tasksFor('llm_invalid')).not.toContain('Configure a provider');
    expect(tasksFor('llm_failed')).not.toContain('Configure a provider');
  });
  it('populates fact sections and a reason-naming placeholder for tasks', () => {
    const d = summarize(rich());
    const t = buildSkeleton(d, 'llm_unconfigured', ctx());
    expect(OnboardingTour.safeParse(t).success).toBe(true);
    expect(t.status).toBe('skeleton');
    expect(t.reasons).toEqual(['llm_unconfigured']);
    expect(t.usage).toBeNull();
    const [arch, crit, run, read, tasks] = t.sections;
    expect(arch.diagram?.nodes).toHaveLength(1);
    expect(arch.body_md).toBeNull();
    expect(crit.files.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(crit.files.every((f) => f.description_source === 'facts')).toBe(true);
    expect(run.steps.map((s) => s.command)).toEqual(['pnpm install']);
    expect(read.basis).toBe('import_graph');
    expect(tasks.tasks).toEqual([]);
    expect(tasks.placeholder).toBe('Needs the model — no model provider is configured. Configure a provider in Settings and Regenerate.');
  });
  it('index reasons come first; built_from records sha/version', () => {
    const state = indexState({ status: 'partial' });
    const d = summarize(inputs({ state }));
    const t = buildSkeleton(d, 'llm_failed', ctx(state));
    expect(t.reasons).toEqual(['index_partial', 'llm_failed']);
    expect(t.built_from).toEqual({ commit_sha: 'abc123', indexer_version: 3, index_status: 'partial', files_indexed: 10, has_clone: true });
  });
  it('empty repo -> placeholders, still valid', () => {
    const t = buildSkeleton(summarize(inputs({ state: null })), 'llm_failed', ctx(null as never));
    expect(OnboardingTour.safeParse(t).success).toBe(true);
    expect(t.sections[3].basis).toBe('none');
    expect(t.sections[2].placeholder).toBe('No scripts or manifests found');
  });
  it('facts_summary.truncated ORs derive caps and block truncation (m7)', () => {
    const d = summarize(inputs());
    expect(buildSkeleton(d, 'llm_failed', ctx()).facts_summary.truncated).toBe(false);
    expect(buildSkeleton(d, 'llm_failed', { ...ctx(), factsBlockTruncated: true }).facts_summary.truncated).toBe(true);
    const capped = summarize(inputs({ endpoints: Array.from({ length: 41 }, () => ({ file: 'a.ts', endpoint: 'GET /' })) }));
    expect(buildSkeleton(capped, 'llm_failed', ctx()).facts_summary.truncated).toBe(true);
  });
  it('never carries env values (names only live in facts)', () => {
    const d = summarize(inputs({ facts: emptyFacts({ envKeys: ['SECRET'] }) }));
    expect(JSON.stringify(buildSkeleton(d, 'llm_failed', ctx()))).not.toContain('abc123secret');
  });
});

describe('helpers', () => {
  it('truncate adds an ellipsis within budget', () => {
    const s = truncate('x'.repeat(10_000), 4000);
    expect(s).toHaveLength(4000);
    expect(s.endsWith('…')).toBe(true);
    expect(truncate('short', 10)).toBe('short');
  });
  it('classifyLlmError', () => {
    expect(classifyLlmError(new Error('openai structured output failed schema validation'))).toBe('llm_invalid');
    expect(classifyLlmError(new Error('timeout'))).toBe('llm_failed');
    expect(classifyLlmError('x')).toBe('llm_failed');
  });
});
