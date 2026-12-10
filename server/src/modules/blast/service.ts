import { BlastRadiusResponse } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';
import { BLAST_LOG_MESSAGE } from './constants.js';
import { mapBlast, resolveDegraded } from './mapper.js';

interface Logger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

/**
 * Blast radius for a PR: a projection of the repo-intel index (one
 * `getBlastRadius` call, no LLM) onto the `BlastRadiusResponse` contract.
 */
export class BlastService {
  constructor(private container: Container) {}

  async build(workspaceId: string, prId: string, log?: Logger): Promise<BlastRadiusResponse> {
    const repo = this.container.reviewRepo;
    // Tenancy gate: the PR must belong to the workspace before any other read.
    const pr = await repo.getPull(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');

    const [repoRow, files] = await Promise.all([repo.getRepo(pr.repoId), repo.getPrFiles(prId)]);
    if (!repoRow) throw new NotFoundError('Repository not found');
    const paths = files.map((f) => f.path);

    const intel = this.container.repoIntel;
    const result = await intel.getBlastRadius(pr.repoId, paths);
    const state = await intel.getIndexState(pr.repoId);

    const mapped = mapBlast(result);
    const { degraded, reason } = resolveDegraded(
      result,
      state,
      this.container.config.repoIntelEnabled,
    );

    const fields = {
      prId,
      repoId: pr.repoId,
      source: result.degraded ? 'fallback_scan' : 'persistent_index',
      indexStatus: state.status,
      files: paths.length,
      symbols: mapped.stats.symbols,
      callers: mapped.stats.callers,
    };
    if (result.degraded) log?.warn(fields, BLAST_LOG_MESSAGE);
    else log?.info(fields, BLAST_LOG_MESSAGE);

    return BlastRadiusResponse.parse({
      changed_symbols: mapped.changed_symbols,
      downstream: mapped.downstream,
      summary: mapped.summary,
      degraded,
      reason,
      repo_id: pr.repoId,
      repo_full_name: repoRow.fullName,
      head_sha: pr.headSha,
      link_sha: state.lastIndexedSha || pr.headSha,
      impacted_endpoints: mapped.impacted_endpoints,
      caller_facts: mapped.caller_facts,
      stats: mapped.stats,
      limits: { max_callers_per_symbol: MAX_CALLERS_PER_SYMBOL, bfs_depth: BFS_DEPTH },
    });
  }
}
