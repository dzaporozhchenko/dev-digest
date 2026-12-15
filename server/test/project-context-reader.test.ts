import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanMarkdown, readDoc } from '../src/modules/project-context/reader.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { globMatcher } from '../src/modules/project-context/helpers.js';
import {
  MAX_CONTEXT_DOC_BYTES,
  MAX_PROJECT_CONTEXT_TOKENS,
} from '../src/modules/project-context/constants.js';
import { DEFAULT_PROJECT_CONTEXT_GLOBS } from '../src/platform/config.js';
import type { Container } from '../src/platform/container.js';

let root: string;
let outside: string;

async function put(rel: string, text: string) {
  const abs = join(root, rel);
  await mkdir(join(abs, '..'), { recursive: true });
  await writeFile(abs, text);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'pc-root-'));
  outside = await mkdtemp(join(tmpdir(), 'pc-out-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const match = globMatcher(DEFAULT_PROJECT_CONTEXT_GLOBS);

describe('scanMarkdown', () => {
  it('lists matching docs sorted, skipping node_modules/.git and non-matching files', async () => {
    await put('docs/b.md', 'b');
    await put('docs/a.md', 'a');
    await put('specs/x/y.md', 'y');
    await put('README.md', 'r');
    await put('src/notes.md', 'n');
    await put('docs/a.txt', 't');
    await put('node_modules/pkg/docs/z.md', 'z');
    await put('.git/docs/g.md', 'g');
    const res = await scanMarkdown(root, match);
    expect(res.paths).toEqual(['docs/a.md', 'docs/b.md', 'specs/x/y.md']);
    expect(res.truncated).toBe(false);
  });

  it('does not list or read a symlinked doc pointing outside the checkout', async () => {
    await writeFile(join(outside, 'secret.md'), 'TOP SECRET');
    await mkdir(join(root, 'docs'), { recursive: true });
    await symlink(join(outside, 'secret.md'), join(root, 'docs/evil.md'));
    await put('docs/ok.md', 'ok');
    expect((await scanMarkdown(root, match)).paths).toEqual(['docs/ok.md']);
    expect(await readDoc(root, 'docs/evil.md')).toBeNull();
  });

  it('does not descend into a symlinked directory', async () => {
    await mkdir(join(outside, 'docs'), { recursive: true });
    await writeFile(join(outside, 'docs/leak.md'), 'leak');
    await symlink(outside, join(root, 'linked'));
    expect((await scanMarkdown(root, match)).paths).toEqual([]);
  });
});

describe('readDoc', () => {
  it('reads a contained doc, refuses oversize and missing files', async () => {
    await put('docs/a.md', 'hello');
    await put('docs/big.md', 'x'.repeat(MAX_CONTEXT_DOC_BYTES + 1));
    expect(await readDoc(root, 'docs/a.md')).toBe('hello');
    expect(await readDoc(root, 'docs/big.md')).toBeNull();
    expect(await readDoc(root, 'docs/nope.md')).toBeNull();
    expect(await readDoc(root, '../x.md')).toBeNull();
  });
});

describe('ProjectContextService.resolveForRun', () => {
  const tokenizer = { count: (s: string) => s.length }; // 1 char = 1 token
  const logs: string[] = [];
  const log = { info: (m: string) => void logs.push(m) };
  const svc = () =>
    new ProjectContextService({
      config: { projectContextGlobs: DEFAULT_PROJECT_CONTEXT_GLOBS },
      tokenizer,
      db: {},
    } as unknown as Container);

  beforeEach(() => {
    logs.length = 0;
  });

  it('returns empty (and does not touch fs) with no attachments or a null clone', async () => {
    expect(await svc().resolveForRun(root, [], log)).toEqual({ specs: [], meta: [], skipped: [] });
    expect(
      await svc().resolveForRun(null, [{ path: 'docs/a.md', via: 'agent' }], log),
    ).toEqual({ specs: [], meta: [], skipped: [{ path: 'docs/a.md', reason: 'no_clone' }] });
    expect(logs.join('\n')).toMatch(/no checkout/);
  });

  it('reads docs in attachment order with type/via/tokens; skips missing and out-of-root, logging both', async () => {
    await put('docs/a.md', 'AAAA');
    await put('specs/b.md', 'BB');
    await put('src/c.md', 'CC'); // exists, but outside the context roots
    const res = await svc().resolveForRun(
      root,
      [
        { path: 'specs/b.md', via: 'agent' },
        { path: 'docs/missing.md', via: 'agent' },
        { path: 'src/c.md', via: 'skill:s' },
        { path: '../../etc/passwd.md', via: 'agent' },
        { path: 'docs/a.md', via: 'skill:s' },
      ],
      log,
    );
    expect(res.specs).toEqual([
      { source: 'specs/b.md', content: 'BB' },
      { source: 'docs/a.md', content: 'AAAA' },
    ]);
    expect(res.meta).toEqual([
      { path: 'specs/b.md', type: 'specs', tokens: 2, via: 'agent' },
      { path: 'docs/a.md', type: 'docs', tokens: 4, via: 'skill:s' },
    ]);
    const skipped = logs.find((l) => l.includes('skipped'))!;
    expect(skipped).toContain('docs/missing.md (not found in this repo)');
    expect(skipped).toContain('src/c.md (outside the context roots)');
    expect(skipped).toContain('../../etc/passwd.md (outside the context roots)');
  });

  it('cuts the doc that crosses the token budget (truncated) and skips the rest', async () => {
    const big = 'x'.repeat(MAX_PROJECT_CONTEXT_TOKENS + 5_000);
    await put('docs/big.md', big);
    await put('docs/after.md', 'after');
    const res = await svc().resolveForRun(
      root,
      [
        { path: 'docs/big.md', via: 'agent' },
        { path: 'docs/after.md', via: 'agent' },
      ],
      log,
    );
    expect(res.meta).toHaveLength(1);
    expect(res.meta[0]).toMatchObject({ path: 'docs/big.md', truncated: true });
    expect(res.specs[0]!.content.length).toBeLessThan(big.length);
    expect(res.specs[0]!.content).toContain('truncated');
    expect(logs.join('\n')).toContain('docs/after.md (token budget exhausted)');
  });

  it('does not flag a doc that fits as truncated', async () => {
    await put('docs/a.md', 'short');
    const res = await svc().resolveForRun(root, [{ path: 'docs/a.md', via: 'agent' }], log);
    expect(res.meta[0]).not.toHaveProperty('truncated');
  });

  it('limits: 6 docs at {2500, 5} -> <=5 used, re-measured sum <= 2500, 6th never read', async () => {
    const attach = [];
    for (let i = 0; i < 6; i++) {
      await put(`docs/d${i}.md`, 'x'.repeat(900));
      attach.push({ path: `docs/d${i}.md`, via: 'agent' });
    }
    const res = await svc().resolveForRun(root, attach, log, { maxTokens: 2500, maxDocs: 5 });
    expect(res.meta.length).toBeLessThanOrEqual(5);
    expect(res.specs.reduce((n, s) => n + tokenizer.count(s.content), 0)).toBeLessThanOrEqual(2500);
    expect(res.skipped.some((s) => s.reason === 'budget')).toBe(true);
    // maxDocs: the doc past the cap is not read at all (its file is gone, yet reason stays 'budget')
    await rm(join(root, 'docs/d5.md'));
    const res2 = await svc().resolveForRun(root, attach, log, { maxTokens: 100_000, maxDocs: 5 });
    expect(res2.meta).toHaveLength(5);
    expect(res2.skipped).toEqual([{ path: 'docs/d5.md', reason: 'budget' }]);
  });

  it('re-measures truncation for token-dense text (CJK/emoji)', async () => {
    await put('docs/cjk.md', '漢字😀'.repeat(500));
    const count = (x: string) => [...x].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 3 : 1), 0);
    const s = new ProjectContextService({
      config: { projectContextGlobs: DEFAULT_PROJECT_CONTEXT_GLOBS },
      tokenizer: { count },
      db: {},
    } as unknown as Container);
    const res = await s.resolveForRun(root, [{ path: 'docs/cjk.md', via: 'agent' }], log, {
      maxTokens: 1000,
    });
    expect(res.specs.reduce((n, sp) => n + count(sp.content), 0)).toBeLessThanOrEqual(1000);
  });
});
