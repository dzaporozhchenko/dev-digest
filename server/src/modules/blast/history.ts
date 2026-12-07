import type { PrHistory, PrHistoryItem } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import {
  HISTORY_BUDGET_MS,
  HISTORY_COMMITS_PER_FILE,
  HISTORY_MAX_COMMITS,
  HISTORY_MAX_FILES,
  HISTORY_MAX_PRS,
} from './constants.js';

interface Logger {
  warn(obj: object, msg: string): void;
}

/**
 * Prior PRs: merged PRs that touched the same files as this PR, via GitHub
 * (commits-by-path → PRs-for-commit). Best-effort: a missing token, a GitHub
 * error or the time budget all degrade to `{ history: [] }`.
 */
export class PrHistoryService {
  constructor(private container: Container) {}

  async build(workspaceId: string, prId: string, log?: Logger): Promise<PrHistory> {
    const repo = this.container.reviewRepo;
    // Tenancy gate: the PR must belong to the workspace before any GitHub call.
    const pr = await repo.getPull(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');

    const [repoRow, files] = await Promise.all([repo.getRepo(pr.repoId), repo.getPrFiles(prId)]);
    if (!repoRow || files.length === 0) return { history: [] };

    const paths = [...files]
      .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
      .slice(0, HISTORY_MAX_FILES)
      .map((f) => f.path);

    let timer: NodeJS.Timeout | undefined;
    try {
      const gh = await this.container.github();
      const work = this.collect(gh, { owner: repoRow.owner, name: repoRow.name }, paths, pr.number);
      const budget = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('history budget exceeded')), HISTORY_BUDGET_MS);
      });
      return { history: await Promise.race([work, budget]) };
    } catch (err) {
      log?.warn(
        { prId, err: err instanceof Error ? err.message : String(err) },
        'blast: prior PRs unavailable',
      );
      return { history: [] };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async collect(
    gh: Awaited<ReturnType<Container['github']>>,
    ref: { owner: string; name: string },
    paths: string[],
    currentNumber: number,
  ): Promise<PrHistoryItem[]> {
    const perFile = await Promise.all(
      paths.map(async (p) => ({ path: p, shas: await gh.listCommitShasForPath(ref, p, HISTORY_COMMITS_PER_FILE) })),
    );

    // sha → files it touched, in discovery order, capped.
    const filesBySha = new Map<string, Set<string>>();
    for (const { path, shas } of perFile) {
      for (const sha of shas) {
        if (!filesBySha.has(sha) && filesBySha.size >= HISTORY_MAX_COMMITS) continue;
        const set = filesBySha.get(sha) ?? new Set<string>();
        set.add(path);
        filesBySha.set(sha, set);
      }
    }

    const byPr = new Map<number, PrHistoryItem>();
    await Promise.all(
      [...filesBySha].map(async ([sha, touched]) => {
        for (const p of await gh.listMergedPullsForCommit(ref, sha)) {
          if (p.number === currentNumber) continue;
          const item = byPr.get(p.number) ?? {
            pr_number: p.number,
            title: p.title,
            merged_at: p.merged_at,
            author: p.author,
            files_overlap: [],
            notes: '',
          };
          for (const f of touched) if (!item.files_overlap.includes(f)) item.files_overlap.push(f);
          byPr.set(p.number, item);
        }
      }),
    );

    return [...byPr.values()]
      .sort((a, b) => (a.merged_at < b.merged_at ? 1 : a.merged_at > b.merged_at ? -1 : 0))
      .slice(0, HISTORY_MAX_PRS);
  }
}
