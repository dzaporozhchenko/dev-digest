/**
 * Validation for repo-relative paths and git refs that came from untrusted text
 * (PR bodies, issue bodies). Pure string checks — no filesystem access.
 */

const MAX_PATH_CHARS = 300;
const SHA_RE = /^[0-9a-f]{7,40}$/;

/** A commit sha (7–40 hex). Branch names and `rev:path` expressions are rejected. */
export function isCommitSha(ref: string): boolean {
  return SHA_RE.test(ref);
}

/**
 * Normalize a repo-relative path; `null` when unsafe: empty, absolute, drive
 * letter, backslash, NUL/control chars, `..` segments or a `.git` segment.
 * A leading `./` and duplicate slashes are collapsed.
 */
export function normalizeRepoPath(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_PATH_CHARS) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null;
  if (raw.startsWith('/') || raw.startsWith('~') || /^[A-Za-z]:/.test(raw)) return null;
  const segs: string[] = [];
  for (const seg of raw.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..' || seg.toLowerCase() === '.git') return null;
    segs.push(seg);
  }
  return segs.length > 0 ? segs.join('/') : null;
}
