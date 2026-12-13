import { z } from 'zod';

// ---- Project Context Folder ----
//
// Markdown documents discovered in a repo checkout (specs/, docs/, insights/ by
// default) that a user attaches by hand to an agent or a skill. Agents and
// skills store the repo-relative PATHS only — never the text; the run executor
// reads the files right before a review and injects them as untrusted data
// under `## Project context`.

/** Which context root a document lives under (nearest specs/docs/insights dir). */
export const ContextDocType = z.enum(['specs', 'docs', 'insights', 'other']);
export type ContextDocType = z.infer<typeof ContextDocType>;

/** Max documents attachable to one agent or skill. */
export const CONTEXT_DOCS_MAX = 50;
/** Max length of one stored repo-relative path. */
export const CONTEXT_DOC_PATH_MAX = 300;

/** A repo-relative markdown path as stored on an agent / skill. */
export const ContextDocPath = z
  .string()
  .trim()
  .min(1)
  .max(CONTEXT_DOC_PATH_MAX)
  .regex(/\.md$/i, 'Only markdown (.md) documents can be attached')
  .refine((p) => !p.startsWith('/') && !p.split('/').includes('..'), {
    message: 'Use a repo-relative path',
  });

/** The ordered set of attached documents (order = position in the prompt). */
export const ContextDocPaths = z
  .array(ContextDocPath)
  .max(CONTEXT_DOCS_MAX)
  .refine((a) => new Set(a).size === a.length, { message: 'Duplicate document path' });

/** One discovered document (listing — no content). */
export const ContextDoc = z.object({
  /** Repo-relative path, e.g. `docs/architecture.md`. */
  path: z.string(),
  /** File name, e.g. `architecture.md`. */
  name: z.string(),
  /** Parent directory with a trailing slash, e.g. `docs/` (`''` at the root). */
  dir: z.string(),
  type: ContextDocType,
  size: z.number().int(),
  /** Approximate prompt cost of the document body. */
  tokens: z.number().int(),
});
export type ContextDoc = z.infer<typeof ContextDoc>;

/** `GET /repos/:id/context-docs` */
export const ContextDocList = z.object({
  /** Search globs in effect (config: PROJECT_CONTEXT_GLOBS). */
  globs: z.array(z.string()),
  /** False when the repo has no local checkout yet (nothing to scan). */
  cloned: z.boolean(),
  /** True when the scan stopped at the file cap. */
  truncated: z.boolean(),
  docs: z.array(ContextDoc),
});
export type ContextDocList = z.infer<typeof ContextDocList>;

/** `GET /repos/:id/context-docs/content?path=` */
export const ContextDocContent = ContextDoc.extend({ content: z.string() });
export type ContextDocContent = z.infer<typeof ContextDocContent>;

/** Per-document attribution of the `## Project context` block in a run trace. */
export const ContextDocMeta = z.object({
  path: z.string(),
  type: ContextDocType,
  tokens: z.number().int(),
  /** `agent` or `skill:<name>` — who attached it. */
  via: z.string(),
  /** True when the body was cut to fit the project-context token budget. */
  truncated: z.boolean().optional(),
});
export type ContextDocMeta = z.infer<typeof ContextDocMeta>;
