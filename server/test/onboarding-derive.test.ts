import { describe, it, expect } from 'vitest';
import { indexReasons, builtFromStatus, summarize, runSteps, readingPath } from '../src/modules/onboarding/derive.js';
import { emptyFacts, emptyGraph, indexState, inputs, ranked, synthState } from './helpers/onboarding-fixture.js';

describe('indexReasons (D4)', () => {
  it('full -> no reasons', () => expect(indexReasons(indexState(), true, true)).toEqual([]));
  it('partial -> index_partial', () => expect(indexReasons(indexState({ status: 'partial' }), true, true)).toEqual(['index_partial']));
  it('persisted degraded -> index_partial (m1)', () =>
    expect(indexReasons(indexState({ status: 'degraded' }), true, true)).toEqual(['index_partial']));
  it('failed -> index_failed', () => expect(indexReasons(indexState({ status: 'failed' }), true, true)).toEqual(['index_failed']));
  it('synthesised no_data -> index_missing', () => expect(indexReasons(synthState(), true, true)).toEqual(['index_missing']));
  it('no row -> index_missing', () => expect(indexReasons(null, true, true)).toEqual(['index_missing']));
  it('flag off -> index_disabled', () => expect(indexReasons(indexState(), false, true)).toEqual(['index_disabled']));
  it('no clone is added alongside', () =>
    expect(indexReasons(indexState({ status: 'partial' }), true, false)).toEqual(['index_partial', 'no_clone']));
  it('built_from status maps synthesised to missing, persisted degraded stays', () => {
    expect(builtFromStatus(synthState())).toBe('missing');
    expect(builtFromStatus(indexState({ status: 'degraded' }))).toBe('degraded');
  });
});

describe('readingPath (D5/D8)', () => {
  it('uses ranked files, <= 8, with basis import_graph', () => {
    const g = emptyGraph({ ranked: Array.from({ length: 12 }, (_, i) => ranked(`src/f${i}.ts`, 1 - i / 100, i)) });
    const r = readingPath(g, ['README.md']);
    expect(r.basis).toBe('import_graph');
    expect(r.items).toHaveLength(8);
    expect(r.capHit).toBe(true);
  });
  it('falls back to key files: README, manifest, rest', () => {
    const r = readingPath(emptyGraph(), ['pyproject.toml', 'docker-compose.yml', 'README.md']);
    expect(r.basis).toBe('key_files');
    expect(r.items.map((i) => i.path)).toEqual(['README.md', 'pyproject.toml', 'docker-compose.yml']);
  });
  it('none when nothing exists', () => expect(readingPath(emptyGraph(), []).basis).toBe('none'));
});

describe('runSteps (D9)', () => {
  it('orders install, env, compose, then dev/start/test; caps at 8', () => {
    const facts = emptyFacts({
      lockfiles: ['pnpm-lock.yaml'],
      keyFiles: ['.env.example', 'package.json'],
      compose: { path: 'docker-compose.yml', text: '' },
      manifests: [
        { path: 'package.json', ecosystem: 'node', name: 'x', description: null, deps: [], scripts: { dev: 'a', test: 'b', build: 'c' } },
      ],
    });
    const { steps } = runSteps(facts);
    expect(steps.map((s) => s.command)).toEqual(['pnpm install', 'cp .env.example .env', 'docker compose up -d', 'pnpm dev', 'pnpm test']);
  });
  it('caps at 8', () => {
    const manifests = Array.from({ length: 10 }, (_, i) => ({
      path: `pkg${i}/package.json`, ecosystem: 'node' as const, name: null, description: null, deps: [], scripts: { dev: 'x' },
    }));
    const r = runSteps(emptyFacts({ lockfiles: ['yarn.lock'], manifests }));
    expect(r.steps).toHaveLength(8);
    expect(r.capHit).toBe(true);
  });
  it('no lockfile, no env, no compose -> none', () => expect(runSteps(emptyFacts()).steps).toEqual([]));
});

describe('summarize', () => {
  it('critical paths: chain files first, <= 6, fact description without zero parts', () => {
    const g = emptyGraph({
      ranked: Array.from({ length: 10 }, (_, i) => ranked(`src/f${i}.ts`, 1 - i / 100, i === 0 ? 14 : 0)),
      chains: [['src/f5.ts', 'src/f0.ts']],
    });
    const d = summarize(inputs({ graph: g, endpoints: [{ file: 'src/f0.ts', endpoint: 'GET /a' }] }));
    expect(d.critical).toHaveLength(6);
    expect(d.critical[0]?.path).toBe('src/f5.ts');
    const f0 = d.critical.find((c) => c.path === 'src/f0.ts');
    expect(f0?.description).toBe('imported by 14 files · declares 1 route');
    expect(d.truncated).toBe(true);
  });
  it('routes capped at 40 with total', () => {
    const endpoints = Array.from({ length: 120 }, (_, i) => ({ file: 'a.ts', endpoint: `GET /r${i}` }));
    const d = summarize(inputs({ endpoints }));
    expect(d.routes.listed).toHaveLength(40);
    expect(d.routes.total).toBe(120);
    expect(d.truncated).toBe(true);
  });
  it('is not truncated for a small repo', () => expect(summarize(inputs()).truncated).toBe(false));
  it('grounded paths include ranked and key files', () => {
    const d = summarize(inputs({ graph: emptyGraph({ ranked: [ranked('src/a.ts', 1)] }), facts: emptyFacts({ keyFiles: ['README.md'] }) }));
    expect(d.groundedPaths.has('src/a.ts')).toBe(true);
    expect(d.groundedPaths.has('README.md')).toBe(true);
    expect(d.groundedPaths.has('src/invented.ts')).toBe(false);
  });
});
