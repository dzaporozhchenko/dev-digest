import { describe, it, expect } from 'vitest';
import { PrHistoryService } from '../src/modules/blast/history.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { NotFoundError } from '../src/platform/errors.js';
import {
  HISTORY_MAX_FILES,
  HISTORY_MAX_PRS,
  HISTORY_COMMITS_PER_FILE,
} from '../src/modules/blast/constants.js';

const PR = { id: 'pr1', repoId: 'repo1', number: 10 };

function setup(gh: MockGitHubClient | 'no-token', files: { path: string; additions: number; deletions: number }[]) {
  const container = {
    reviewRepo: {
      getPull: async (ws: string, id: string) => (ws === 'ws1' && id === 'pr1' ? PR : undefined),
      getRepo: async () => ({ owner: 'acme', name: 'api' }),
      getPrFiles: async () => files,
    },
    github: async () => {
      if (gh === 'no-token') throw new Error('no token');
      return gh;
    },
  };
  return new PrHistoryService(container as never);
}

const pr = (number: number, merged_at: string) => ({ number, title: `PR ${number}`, author: 'ana', merged_at });

describe('PrHistoryService', () => {
  it('aggregates overlapping files, excludes the current PR, sorts newest first and caps', async () => {
    const many = Array.from({ length: HISTORY_MAX_PRS + 3 }, (_, i) => i + 100);
    const gh = new MockGitHubClient({
      commitsByPath: { 'a.ts': ['s1', 's2'], 'b.ts': ['s1'] },
      pullsByCommit: {
        s1: [pr(10, '2026-01-09T00:00:00Z'), pr(5, '2026-01-02T00:00:00Z')],
        s2: [pr(6, '2026-01-05T00:00:00Z'), ...many.map((n) => pr(n, '2025-01-01T00:00:00Z'))],
      },
    });
    const svc = setup(gh, [
      { path: 'a.ts', additions: 5, deletions: 0 },
      { path: 'b.ts', additions: 1, deletions: 0 },
    ]);
    const { history } = await svc.build('ws1', 'pr1');
    expect(history.length).toBe(HISTORY_MAX_PRS);
    expect(history.map((h) => h.pr_number).slice(0, 2)).toEqual([6, 5]);
    expect(history.find((h) => h.pr_number === 10)).toBeUndefined();
    expect(history.find((h) => h.pr_number === 5)!.files_overlap.sort()).toEqual(['a.ts', 'b.ts']);
    expect(history[0]!.notes).toBe('');
  });

  it('probes only the largest HISTORY_MAX_FILES files and HISTORY_COMMITS_PER_FILE commits', async () => {
    const gh = new MockGitHubClient({
      commitsByPath: Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => [
          `f${i}.ts`,
          Array.from({ length: HISTORY_COMMITS_PER_FILE + 5 }, (_, j) => `c${i}-${j}`),
        ]),
      ),
    });
    const files = Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.ts`, additions: i, deletions: 0 }));
    await setup(gh, files).build('ws1', 'pr1');
    expect(gh.historyCalls.commits).toBe(HISTORY_MAX_FILES);
    expect(gh.historyCalls.pulls).toBeLessThanOrEqual(15);
  });

  it('a GitHub failure or a missing token gives an empty list and a warning', async () => {
    const warns: string[] = [];
    const log = { warn: (_o: object, m: string) => void warns.push(m) };
    const files = [{ path: 'a.ts', additions: 1, deletions: 0 }];
    expect((await setup(new MockGitHubClient({ failHistory: true }), files).build('ws1', 'pr1', log)).history).toEqual([]);
    expect((await setup('no-token', files).build('ws1', 'pr1', log)).history).toEqual([]);
    expect(warns).toHaveLength(2);
  });

  it('404 for an unknown / foreign PR', async () => {
    const svc = setup(new MockGitHubClient(), []);
    await expect(svc.build('other', 'pr1')).rejects.toBeInstanceOf(NotFoundError);
  });
});
