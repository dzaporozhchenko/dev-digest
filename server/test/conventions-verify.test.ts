import { describe, it, expect } from 'vitest';
import {
  locateSnippet,
  normalizeEvidencePath,
  verifyCandidates,
} from '../src/modules/conventions/verify.js';
import { ruleKey } from '../src/modules/conventions/helpers.js';

const USERS = [
  "import { db } from '../db';",
  '',
  'export async function getUser(id: string) {',
  '  const user = await db.users.find(id);',
  '  const posts = await db.posts.findMany({ userId: id });',
  '  return { user, posts };',
  '}',
].join('\n');

const files = new Map([['src/api/users.ts', USERS]]);

const cand = (over: Partial<{ rule: string; evidence_path: string; evidence_snippet: string; confidence: number }>) => ({
  rule: 'Use async/await instead of .then() chains',
  evidence_path: 'src/api/users.ts',
  evidence_snippet: 'const user = await db.users.find(id);',
  confidence: 0.9,
  ...over,
});

describe('conventions evidence check', () => {
  it('keeps a candidate whose snippet is in a sampled file, with its line range', () => {
    const { kept, dropped } = verifyCandidates([cand({})], files);
    expect(dropped).toEqual([]);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ evidencePath: 'src/api/users.ts', lineStart: 4, lineEnd: 4 });
  });

  it('matches multi-line snippets regardless of indentation and blank lines', () => {
    const snippet = 'const user = await db.users.find(id);\n\n    const posts = await db.posts.findMany({ userId: id });';
    expect(locateSnippet(USERS, snippet)).toEqual({ lineStart: 4, lineEnd: 5 });
    const { kept } = verifyCandidates([cand({ evidence_snippet: snippet })], files);
    // Stored snippet is the real file text, not the model's copy.
    expect(kept[0]!.evidenceSnippet).toBe(USERS.split('\n').slice(3, 5).join('\n'));
  });

  it('drops a candidate whose file was not sampled (incl. path traversal)', () => {
    const { kept, dropped } = verifyCandidates(
      [cand({ evidence_path: 'src/api/ghost.ts' }), cand({ evidence_path: '../../.env' })],
      files,
    );
    expect(kept).toEqual([]);
    expect(dropped.map((d) => d.reason)).toEqual(['unknown_file', 'unknown_file']);
  });

  it('drops a snippet that is not in the file', () => {
    const { dropped } = verifyCandidates(
      [cand({ evidence_snippet: 'const user = await db.users.findOrFail(id);' })],
      files,
    );
    expect(dropped[0]!.reason).toBe('snippet_not_found');
  });

  it('drops trivially short snippets', () => {
    const { dropped } = verifyCandidates([cand({ evidence_snippet: '}' })], files);
    expect(dropped[0]!.reason).toBe('snippet_too_short');
  });

  it('accepts ./ prefixes and :line suffixes the model may add to paths', () => {
    expect(normalizeEvidencePath('./src/api/users.ts:4-5')).toBe('src/api/users.ts');
    const { kept } = verifyCandidates([cand({ evidence_path: './src/api/users.ts:4' })], files);
    expect(kept).toHaveLength(1);
  });

  it('clamps confidence into 0..1', () => {
    const { kept } = verifyCandidates([cand({ confidence: 1.4 })], files);
    expect(kept[0]!.confidence).toBe(1);
  });

  it('ruleKey ignores case and punctuation', () => {
    expect(ruleKey('Use async/await — not .then()!')).toBe(ruleKey('use async await not then'));
  });
});
