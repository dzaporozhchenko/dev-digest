import { describe, it, expect } from 'vitest';
import {
  acceptDocPath,
  docTypeFor,
  globMatcher,
  globToRegExp,
  mergeAttachments,
  splitPath,
  truncateToTokens,
} from '../src/modules/project-context/helpers.js';
import { DEFAULT_PROJECT_CONTEXT_GLOBS, parseGlobList } from '../src/platform/config.js';

describe('project-context glob matching (default glob)', () => {
  const match = globMatcher(DEFAULT_PROJECT_CONTEXT_GLOBS);

  it('matches docs/specs/insights at any depth, including ** with zero segments', () => {
    expect(match('docs/a.md')).toBe(true);
    expect(match('specs/a.md')).toBe(true);
    expect(match('packages/x/specs/b/c.md')).toBe(true);
    expect(match('insights/n.md')).toBe(true);
    expect(match('docs/deep/er/still/a.md')).toBe(true);
  });

  it('rejects other dirs, non-markdown and root files', () => {
    expect(match('src/a.md')).toBe(false);
    expect(match('docs/a.txt')).toBe(false);
    expect(match('README.md')).toBe(false);
    expect(match('mydocs/a.md')).toBe(false);
  });

  it('supports {a,b} alternation, * and ? within one segment', () => {
    const re = globToRegExp('{adr,rfc}/*.md');
    expect(re.test('adr/1.md')).toBe(true);
    expect(re.test('rfc/2.md')).toBe(true);
    expect(re.test('other/2.md')).toBe(false);
    expect(re.test('adr/x/1.md')).toBe(false); // * does not cross segments
    expect(globToRegExp('doc?/a.md').test('docs/a.md')).toBe(true);
    expect(globToRegExp('doc?/a.md').test('doc/a.md')).toBe(false);
  });

  it('escapes regex metacharacters in literal parts', () => {
    expect(globToRegExp('docs/a.md').test('docs/aXmd')).toBe(false);
  });
});

describe('docTypeFor / splitPath', () => {
  it('uses the nearest (deepest) type directory', () => {
    expect(docTypeFor('docs/specs/a.md')).toBe('specs');
    expect(docTypeFor('specs/docs/a.md')).toBe('docs');
    expect(docTypeFor('insights/x.md')).toBe('insights');
    expect(docTypeFor('notes/a.md')).toBe('other');
    expect(docTypeFor('docs.md')).toBe('other'); // file name is not a directory
  });

  it('splits name and dir', () => {
    expect(splitPath('docs/adr/0001.md')).toEqual({ name: '0001.md', dir: 'docs/adr/' });
    expect(splitPath('a.md')).toEqual({ name: 'a.md', dir: '' });
  });
});

describe('acceptDocPath', () => {
  const inRoots = globMatcher(DEFAULT_PROJECT_CONTEXT_GLOBS);
  it('accepts and normalizes a safe in-root markdown path', () => {
    expect(acceptDocPath('docs/a.md', inRoots)).toBe('docs/a.md');
    expect(acceptDocPath('./docs//a.md', inRoots)).toBe('docs/a.md');
  });
  it.each([
    ['traversal', '../docs/a.md'],
    ['inner traversal', 'docs/../../etc/x.md'],
    ['absolute', '/etc/docs/a.md'],
    ['.git segment', 'docs/.git/a.md'],
    ['non-markdown', 'docs/a.txt'],
    ['out of roots', 'src/a.md'],
    ['backslash', 'docs\\a.md'],
    ['empty', ''],
  ])('rejects %s', (_n, p) => {
    expect(acceptDocPath(p, inRoots)).toBeNull();
  });
});

describe('mergeAttachments', () => {
  it('agent docs first, then skills in order; dedupe keeps first position and attribution', () => {
    const out = mergeAttachments(
      ['docs/a.md', 'docs/b.md'],
      [
        { name: 's1', contextDocs: ['docs/b.md', 'docs/c.md'] },
        { name: 's2', contextDocs: ['docs/c.md', 'docs/d.md'] },
      ],
    );
    expect(out).toEqual([
      { path: 'docs/a.md', via: 'agent' },
      { path: 'docs/b.md', via: 'agent' },
      { path: 'docs/c.md', via: 'skill:s1' },
      { path: 'docs/d.md', via: 'skill:s2' },
    ]);
  });
  it('returns empty when nothing is attached', () => {
    expect(mergeAttachments([], [{ name: 's', contextDocs: [] }])).toEqual([]);
  });
});

describe('truncateToTokens', () => {
  it('returns text unchanged within budget', () => {
    expect(truncateToTokens('hello', 10, 10)).toBe('hello');
  });
  it('cuts proportionally and appends a marker', () => {
    const text = 'x'.repeat(1000);
    const out = truncateToTokens(text, 100, 25);
    expect(out.startsWith('x'.repeat(250))).toBe(true);
    expect(out.startsWith('x'.repeat(251))).toBe(false);
    expect(out).toContain('truncated');
  });
  it('a zero budget keeps no body', () => {
    expect(truncateToTokens('abc', 10, 0).startsWith('\n\n[')).toBe(true);
  });
});

describe('parseGlobList', () => {
  it('blank / undefined → default', () => {
    expect(parseGlobList(undefined)).toEqual(DEFAULT_PROJECT_CONTEXT_GLOBS);
    expect(parseGlobList('  ')).toEqual(DEFAULT_PROJECT_CONTEXT_GLOBS);
    expect(parseGlobList(' , ,')).toEqual(DEFAULT_PROJECT_CONTEXT_GLOBS);
  });
  it('splits on top-level commas, trims, and keeps brace commas', () => {
    expect(parseGlobList('docs/**/*.md, {a,b}/**/*.md ,notes/*.md')).toEqual([
      'docs/**/*.md',
      '{a,b}/**/*.md',
      'notes/*.md',
    ]);
  });
  it('the default itself round-trips', () => {
    expect(parseGlobList(DEFAULT_PROJECT_CONTEXT_GLOBS.join(','))).toEqual(DEFAULT_PROJECT_CONTEXT_GLOBS);
  });
});
