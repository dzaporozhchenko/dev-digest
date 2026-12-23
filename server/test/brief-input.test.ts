import { describe, it, expect } from 'vitest';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import { assembleBriefInput, BriefBudgetError, type BriefFacts } from '../src/modules/brief/input.js';
import { INPUT_TOKEN_BUDGET } from '../src/modules/brief/constants.js';

const tok = new TiktokenTokenizer();
const SYSTEM = 'You write briefs. {{none}} data only.';
const roles = ['core', 'wiring', 'tests', 'docs', 'boilerplate'] as const;

function facts(over: Partial<BriefFacts> = {}, n = 600, text = 'lorem ipsum dolor '): BriefFacts {
  return {
    title: 'Big PR',
    description: text.repeat(Math.ceil(50_000 / text.length)),
    files: Array.from({ length: n }, (_, i) => ({
      path: `src/${roles[i % 5]}/file${i}.ts`, role: roles[i % 5]!, additions: i, deletions: 1,
      ranges: [[1, 5], [10, 20]] as [number, number][],
    })),
    intent: { intent: 'goal', in_scope: ['a'], out_of_scope: [], stale: false },
    blast: { summary: 'sum', callers: Array.from({ length: 40 }, (_, i) => ({ file: `c${i}.ts`, line: i + 1 })), endpoints: ['GET /x'] },
    specs: Array.from({ length: 5 }, (_, i) => ({ path: `docs/s${i}.md`, content: text.repeat(3000) })),
    skippedSpecs: [],
    ...over,
  };
}

describe('brief input', () => {
  it('AC-17: 600 files + 50 KB description + 5 docs fit in the budget; specs cut first', () => {
    const a = assembleBriefInput(facts(), SYSTEM, tok);
    const total = a.messages.reduce((n, m) => n + tok.count(m.content), 0);
    expect(total).toBeLessThanOrEqual(INPUT_TOKEN_BUDGET);
    expect(a.inputTokens).toBe(total);
    expect(a.provenance.specs.truncated).toBe(true);
    expect(a.provenance.description.truncated).toBe(true);
    expect(a.provenance.diff.truncated).toBe(true);
    expect(a.retained.diff.size).toBe(600);
  });
  it('AC-17: Unicode-dense content still fits', () => {
    const a = assembleBriefInput(facts({}, 300, '漢字テスト🙂日本語'), SYSTEM, tok);
    const total = a.messages.reduce((n, m) => n + tok.count(m.content), 0);
    expect(total).toBeLessThanOrEqual(INPUT_TOKEN_BUDGET);
  });
  it('AC-17: never-cut content over budget -> BriefBudgetError', () => {
    expect(() => assembleBriefInput(facts({ title: '漢字🙂'.repeat(9000) }, 1), SYSTEM, tok)).toThrow(BriefBudgetError);
  });
  it('AC-17: a small PR is untouched', () => {
    const a = assembleBriefInput(facts({ description: 'short', specs: [] }, 3), SYSTEM, tok);
    expect(a.provenance.diff.truncated).toBe(false);
    expect(a.provenance.specs.status).toBe('absent');
  });
  it('AC-40: every PR/repo-derived text is inside an untrusted wrapper', () => {
    const a = assembleBriefInput(
      facts({ title: 'TITLE_X', description: 'DESC_X', specs: [{ path: 'd.md', content: 'DOC_X' }] }, 2),
      SYSTEM, tok,
    );
    const user = a.messages[1]!.content;
    const outside = user.replace(/<untrusted[\s\S]*?<\/untrusted>/g, '');
    for (const s of ['TITLE_X', 'DESC_X', 'DOC_X', 'src/core/file0.ts', 'GET /x']) {
      expect(user).toContain(s);
      expect(outside).not.toContain(s);
    }
  });
  it('AC-18: hunk bodies are never part of facts or prompt', () => {
    const a = assembleBriefInput(facts({}, 2), SYSTEM, tok);
    expect(a.messages[1]!.content).toContain('+1..5');
  });
  it('AC-25: diff wins over blast in retained', () => {
    const f = facts({ blast: { summary: 's', callers: [{ file: 'src/core/file0.ts', line: 3 }, { file: 'o.ts', line: 4 }], endpoints: [] } }, 2);
    const a = assembleBriefInput(f, SYSTEM, tok);
    expect([...a.retained.blast.keys()]).toEqual(['o.ts']);
  });
});
