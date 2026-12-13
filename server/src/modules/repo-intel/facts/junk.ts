/**
 * Path kinds excluded from rank-driven file samples (conventions/onboarding):
 * tests, configs, declaration files, migrations, fixtures. Substring match.
 * This is the same set the legacy `repo-intel/service.ts` used.
 */
export const JUNK_PATH_PATTERNS = [
  '.test.',
  '.spec.',
  '.d.ts',
  '__tests__/',
  '__mocks__/',
  '/test/',
  '/tests/',
  '/migrations/',
  '/__fixtures__/',
  '.config.',
  'vitest.',
  'jest.',
  'eslint',
  'prettier',
] as const;

/** Legacy semantics: substring match on the path as given. */
export function isJunkPath(path: string): boolean {
  const lower = path.toLowerCase();
  return JUNK_PATH_PATTERNS.some((p) => lower.includes(p));
}

/**
 * Same patterns, matched against `'/' + path` so root-level `test/x.ts` and
 * `migrations/x.sql` (no leading slash) are caught too. New methods only —
 * the legacy `isJunkPath` stays byte-compatible for existing callers.
 */
export function isJunkPathRooted(path: string): boolean {
  return isJunkPath('/' + path);
}
