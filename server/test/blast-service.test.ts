import { describe, it, expect, vi } from 'vitest';
import { BlastRadiusResponse } from '@devdigest/shared';
import { BlastService } from '../src/modules/blast/service.js';
import { NotFoundError } from '../src/platform/errors.js';
import type { BlastResult, IndexState } from '../src/modules/repo-intel/types.js';

const PR = { id: 'pr1', repoId: 'repo1', headSha: 'headsha' };
const STATE: IndexState = {
  repoId: 'repo1',
  status: 'full',
  filesIndexed: 3,
  filesSkipped: 0,
  durationMs: 1,
  lastIndexedSha: 'indexsha',
  indexerVersion: 2,
  updatedAt: new Date(0),
};
const RESULT: BlastResult = {
  changedSymbols: [{ file: 'src/a.ts', name: 'helper', kind: 'function' }],
  callers: [{ file: 'src/b.ts', symbol: 'run', viaSymbol: 'helper', line: 7, rank: 1 }],
  impactedEndpoints: ['GET /x'],
  factsByFile: { 'src/b.ts': { endpoints: ['GET /x'], crons: [] } },
  degraded: false,
};

function setup(opts: { pr?: typeof PR | undefined; result?: BlastResult; state?: IndexState } = {}) {
  const getBlastRadius = vi.fn(async () => opts.result ?? RESULT);
  const getPull = vi.fn(async (ws: string, id: string) =>
    ws === 'ws1' && id === 'pr1' && !('pr' in opts && opts.pr === undefined) ? PR : undefined,
  );
  const container = {
    config: { repoIntelEnabled: true },
    reviewRepo: {
      getPull,
      getRepo: async () => ({ fullName: 'acme/repo' }),
      getPrFiles: async () => [{ path: 'src/a.ts' }, { path: 'README.md' }],
    },
    repoIntel: { getBlastRadius, getIndexState: async () => opts.state ?? STATE },
  };
  return { service: new BlastService(container as never), getBlastRadius };
}

describe('BlastService', () => {
  it('calls getBlastRadius exactly once with the PR file paths and returns a valid contract', async () => {
    const { service, getBlastRadius } = setup();
    const info = vi.fn();
    const out = await service.build('ws1', 'pr1', { info, warn: vi.fn() });
    expect(getBlastRadius).toHaveBeenCalledTimes(1);
    expect(getBlastRadius).toHaveBeenCalledWith('repo1', ['src/a.ts', 'README.md']);
    expect(() => BlastRadiusResponse.parse(out)).not.toThrow();
    expect(out.link_sha).toBe('indexsha');
    expect(out.repo_full_name).toBe('acme/repo');
    expect(out.degraded).toBe(false);
    expect(info.mock.calls[0]![0]).toMatchObject({ source: 'persistent_index' });
  });

  it('falls back to the PR head sha when there is no index sha, and flags degraded', async () => {
    const { service } = setup({
      result: { ...RESULT, degraded: true, reason: 'no_data' },
      state: { ...STATE, status: 'degraded', lastIndexedSha: '', degradedReason: 'no_data' },
    });
    const warn = vi.fn();
    const out = await service.build('ws1', 'pr1', { info: vi.fn(), warn });
    expect(out.link_sha).toBe('headsha');
    expect(out).toMatchObject({ degraded: true, reason: 'no_data' });
    expect(warn.mock.calls[0]![0]).toMatchObject({ source: 'fallback_scan' });
  });

  it('throws NotFoundError for an unknown / foreign PR', async () => {
    const { service } = setup();
    await expect(service.build('ws2', 'pr1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.build('ws1', 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });
});
