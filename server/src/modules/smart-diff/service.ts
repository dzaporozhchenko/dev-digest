import type { SmartDiff, SmartDiffGroup } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { classifyFile } from './classify.js';
import { ROLE_ORDER } from './constants.js';
import { findingLinesFor, latestReviewPerAgent } from './helpers.js';

/**
 * Smart Diff: PR files grouped by role + the lines of the latest review's findings.
 * DB-only — no model calls — so it works before the first review.
 */
export class SmartDiffService {
  constructor(private container: Container) {}

  async build(workspaceId: string, prId: string): Promise<SmartDiff> {
    const repo = this.container.reviewRepo;
    // Tenancy gate: the PR must belong to the workspace before any file/review read.
    const pr = await repo.getPull(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');

    const [files, bundles] = await Promise.all([repo.getPrFiles(prId), repo.reviewsForPull(prId)]);
    const latest = latestReviewPerAgent(bundles);

    const groups: SmartDiffGroup[] = ROLE_ORDER.map((role) => ({ role, files: [] }));
    const byRole = new Map(groups.map((g) => [g.role, g]));
    const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    for (const f of sorted) {
      byRole.get(classifyFile(f.path))!.files.push({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
        finding_lines: findingLinesFor(f.path, latest),
      });
    }

    return {
      groups,
      split_suggestion: {
        too_big: false,
        total_lines: files.reduce((n, f) => n + f.additions + f.deletions, 0),
        proposed_splits: [],
      },
    };
  }
}
