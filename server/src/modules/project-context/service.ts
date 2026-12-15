import type { Container } from '../../platform/container.js';
import type { ContextDoc, ContextDocContent, ContextDocList, ContextDocMeta } from '@devdigest/shared';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { DEFAULT_PROJECT_CONTEXT_GLOBS } from '../../platform/config.js';
import { ProjectContextRepository } from './repository.js';
import { readDoc, scanMarkdown } from './reader.js';
import {
  acceptDocPath,
  docTypeFor,
  globMatcher,
  splitPath,
  truncateToTokens,
  type DocAttachment,
} from './helpers.js';
import { MAX_PROJECT_CONTEXT_TOKENS, MIN_DOC_TOKENS_TO_INCLUDE } from './constants.js';

/** One document resolved for a run: what goes into the prompt + its trace entry. */
export interface ResolvedProjectContext {
  /** Prompt chunks for `## Project context`, in order (source = repo path). */
  specs: { source: string; content: string }[];
  /** Trace attribution, same order. */
  meta: ContextDocMeta[];
  /** Attachments that did not make it in, with the reason. */
  skipped: { path: string; reason: 'missing' | 'outside_roots' | 'budget' | 'no_clone' }[];
}

/** Minimal sink for run-time progress lines (RunLogger-compatible). */
export interface ContextLog {
  info(msg: string, data?: unknown): void;
}

/**
 * Project Context Folder — lists the markdown documents of a repo checkout
 * (recursive, under the configured globs), serves one for preview, and
 * resolves an agent's attached paths into prompt chunks right before a run.
 * No LLM call anywhere: attaching context costs prompt tokens only.
 */
export class ProjectContextService {
  private repo: ProjectContextRepository;
  private globs: string[];
  private inRoots: (path: string) => boolean;

  constructor(private container: Container) {
    this.repo = new ProjectContextRepository(container.db);
    this.globs = container.config?.projectContextGlobs ?? DEFAULT_PROJECT_CONTEXT_GLOBS;
    this.inRoots = globMatcher(this.globs);
  }

  /** `GET /repos/:id/context-docs` — every matching doc with its size + token cost. */
  async list(workspaceId: string, repoId: string): Promise<ContextDocList> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    const globs = this.globs;
    if (!repo.clonePath) return { globs, cloned: false, truncated: false, docs: [] };

    const { paths, truncated } = await scanMarkdown(repo.clonePath, this.inRoots);
    const docs: ContextDoc[] = [];
    for (const path of paths) {
      const content = await readDoc(repo.clonePath, path);
      if (content == null) continue; // too big / escaped / vanished → not attachable
      docs.push(this.describe(path, content));
    }
    return { globs, cloned: true, truncated, docs };
  }

  /** `GET /repos/:id/context-docs/content?path=` — one document for preview. */
  async content(workspaceId: string, repoId: string, rawPath: string): Promise<ContextDocContent> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    const path = acceptDocPath(rawPath, this.inRoots);
    if (!path) throw new ValidationError('Not a project-context document path');
    if (!repo.clonePath) throw new NotFoundError('The repo has no checkout yet');
    const content = await readDoc(repo.clonePath, path);
    if (content == null) throw new NotFoundError(`Document not found: ${path}`);
    return { ...this.describe(path, content), content };
  }

  /**
   * Read the attached documents from the reviewed repo's checkout and turn
   * them into prompt chunks, in attachment order, under a token budget.
   * Never throws for a bad document — a missing / unsafe / out-of-root path is
   * skipped and logged so the run still happens (and the trace shows why).
   */
  async resolveForRun(
    clonePath: string | null,
    attachments: DocAttachment[],
    log: ContextLog,
    limits?: { maxTokens?: number; maxDocs?: number },
  ): Promise<ResolvedProjectContext> {
    const out: ResolvedProjectContext = { specs: [], meta: [], skipped: [] };
    if (attachments.length === 0) {
      log.info('project context: no documents attached');
      return out;
    }
    if (!clonePath) {
      log.info(`project context: repo has no checkout — skipped ${attachments.length} document(s)`);
      out.skipped = attachments.map((a) => ({ path: a.path, reason: 'no_clone' as const }));
      return out;
    }

    let remaining = limits?.maxTokens ?? MAX_PROJECT_CONTEXT_TOKENS;
    const maxDocs = limits?.maxDocs ?? Infinity;
    const skipped: string[] = [];
    for (const a of attachments) {
      const path = acceptDocPath(a.path, this.inRoots);
      if (!path) {
        out.skipped.push({ path: a.path, reason: 'outside_roots' });
        skipped.push(`${a.path} (outside the context roots)`);
        continue;
      }
      // Budget checks come before the read: an exhausted budget reads no more files.
      if (out.specs.length >= maxDocs || remaining < MIN_DOC_TOKENS_TO_INCLUDE) {
        out.skipped.push({ path, reason: 'budget' });
        skipped.push(`${path} (token budget exhausted)`);
        continue;
      }
      const text = await readDoc(clonePath, path);
      if (text == null) {
        out.skipped.push({ path, reason: 'missing' });
        skipped.push(`${a.path} (not found in this repo)`);
        continue;
      }
      const tokens = this.container.tokenizer.count(text);
      const truncated = tokens > remaining;
      let content = text;
      let used = tokens;
      if (truncated) {
        // truncateToTokens is a ratio estimate: re-measure and cut again until it really fits.
        let budget = remaining;
        content = truncateToTokens(text, tokens, budget);
        used = this.container.tokenizer.count(content);
        while (used > remaining && budget > 0) {
          budget = Math.min(budget - 1, Math.floor((budget * remaining) / used));
          content = budget > 0 ? truncateToTokens(text, tokens, budget) : '';
          used = this.container.tokenizer.count(content);
        }
        if (used > remaining || content === '') {
          out.skipped.push({ path, reason: 'budget' });
          skipped.push(`${path} (token budget exhausted)`);
          continue;
        }
      }
      remaining -= used;
      out.specs.push({ source: path, content });
      out.meta.push({
        path,
        type: docTypeFor(path),
        tokens: used,
        via: a.via,
        ...(truncated ? { truncated: true } : {}),
      });
    }

    const total = out.meta.reduce((n, m) => n + m.tokens, 0);
    if (out.meta.length > 0) {
      log.info(
        `project context: ${out.meta.length} document(s), ${total.toLocaleString('en-US')} tokens — ${out.meta.map((m) => m.path).join(', ')}`,
        { specs: out.meta },
      );
    }
    if (skipped.length > 0) log.info(`project context: skipped ${skipped.join('; ')}`);
    return out;
  }

  private describe(path: string, content: string): ContextDoc {
    return {
      path,
      ...splitPath(path),
      type: docTypeFor(path),
      size: Buffer.byteLength(content, 'utf8'),
      tokens: this.container.tokenizer.count(content),
    };
  }
}
