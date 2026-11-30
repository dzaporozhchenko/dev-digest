import type { GitHubClient, RepoRef, UnifiedDiff } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import type { PullRow } from '../../db/rows.js';
import {
  BRANCH_MAX_CHARS,
  CHANGED_PATHS_MAX_CHARS,
  COMMITS_MAX_CHARS,
  DESCRIPTION_MAX_CHARS,
  ISSUE_MAX_CHARS,
  ISSUE_MAX_COUNT,
  PLAN_DOC_MAX_BYTES,
  PLAN_DOC_MAX_CHARS,
  PR_ADDED_DOC_MAX_CHARS,
  TITLE_MAX_CHARS,
} from './constants.js';
import {
  addedDocs,
  applyBudget,
  branchText,
  capText,
  changedPathsText,
  cleanDescription,
  commitsText,
  extractDocPaths,
  extractExternalHosts,
  extractTicketKeys,
  isSameRepo,
  parseIssueRefs,
  skipped,
  type SourceItem,
} from './helpers.js';

/**
 * Collects the intent sources in priority order, within the input budget.
 *
 * Network/file policy (SSRF + path safety):
 *  - external URLs and ticket keys are only RECORDED, never fetched;
 *  - issues come from `github().getIssue` for the PR's OWN repo only (owner/name
 *    come from the DB, never from a URL in the text);
 *  - plan docs are same-repo paths read at `pull.headSha` — git objects first,
 *    GitHub contents API as fallback; refs inside URLs are ignored.
 */
export async function gatherSources(
  container: Container,
  input: {
    repo: RepoRef;
    repoFullName: string;
    pull: PullRow;
    diff: UnifiedDiff;
    commitMessages: string[];
  },
): Promise<SourceItem[]> {
  const { repo, repoFullName, pull, diff } = input;
  const body = pull.body ?? '';
  const items: SourceItem[] = [];

  // 1–2. title, description (DB)
  items.push(capText({ kind: 'title', ref: '', text: pull.title }, TITLE_MAX_CHARS));
  const description = cleanDescription(body);
  if (description) {
    items.push(capText({ kind: 'description', ref: '', text: description }, DESCRIPTION_MAX_CHARS));
  }

  // GitHub client — absent token degrades every GitHub-backed source to `unresolved`.
  let gh: GitHubClient | null = null;
  let ghReason = '';
  try {
    gh = await container.github();
  } catch {
    ghReason = 'no GitHub token';
  }

  // 3. linked issues
  const refs = parseIssueRefs(`${pull.title}\n${body}`, repoFullName).filter(
    (r) => !(isSameRepo(r, repoFullName) && r.n === pull.number),
  );
  const same = refs.filter((r) => isSameRepo(r, repoFullName)).slice(0, ISSUE_MAX_COUNT);
  const foreign = refs.filter((r) => !isSameRepo(r, repoFullName)).slice(0, ISSUE_MAX_COUNT);
  for (const r of same) {
    const ref = `#${r.n}`;
    if (!gh) {
      items.push(skipped('linked_issue', ref, 'unresolved', ghReason));
      continue;
    }
    try {
      const issue = await gh.getIssue(repo, r.n);
      const text = `${issue.title}\n\n${issue.body ?? ''}`.trim();
      items.push(capText({ kind: 'linked_issue', ref, text }, ISSUE_MAX_CHARS));
    } catch {
      items.push(skipped('linked_issue', ref, 'unresolved', 'could not fetch issue'));
    }
  }
  for (const r of foreign) {
    items.push(skipped('linked_issue', `${r.owner}/${r.name}#${r.n}`, 'skipped', 'other repository'));
  }

  // 4. plan docs referenced in the body — same repo, at head sha
  for (const path of extractDocPaths(body, repoFullName)) {
    let text: string | null = null;
    let failed = false;
    try {
      text = await container.git.readFileAt(repo, pull.headSha, path, PLAN_DOC_MAX_BYTES);
    } catch {
      text = null;
    }
    if (text === null && gh) {
      try {
        text = await gh.getFileContent(repo, path, pull.headSha);
      } catch {
        failed = true;
      }
    }
    if (text === null) {
      const reason = failed
        ? 'could not fetch file'
        : gh
          ? 'not found at head commit'
          : `not in local clone (${ghReason})`;
      items.push(skipped('plan_doc', path, 'unresolved', reason));
    } else {
      items.push(capText({ kind: 'plan_doc', ref: path, text }, PLAN_DOC_MAX_CHARS));
    }
  }

  // 5. docs added/edited by the PR itself (no I/O)
  for (const d of addedDocs(diff)) {
    items.push(capText({ kind: 'pr_added_doc', ref: d.path, text: d.text }, PR_ADDED_DOC_MAX_CHARS));
  }

  // 6–7. recorded, never loaded
  for (const key of extractTicketKeys(pull.title, body, pull.branch)) {
    items.push(skipped('ticket_key', key, 'skipped', 'no tracker integration'));
  }
  for (const host of extractExternalHosts(`${pull.title}\n${body}`, repoFullName)) {
    items.push(skipped('external_link', host, 'skipped', 'external links are never fetched'));
  }

  // 8–10. indirect signals
  const branch = branchText(pull.branch);
  if (branch) items.push(capText({ kind: 'branch', ref: '', text: branch }, BRANCH_MAX_CHARS));
  const commits = commitsText(input.commitMessages);
  if (commits) items.push(capText({ kind: 'commits', ref: '', text: commits }, COMMITS_MAX_CHARS));
  if (diff.files.length > 0) {
    items.push(
      capText({ kind: 'changed_paths', ref: '', text: changedPathsText(diff) }, CHANGED_PATHS_MAX_CHARS),
    );
  }

  return applyBudget(items);
}
