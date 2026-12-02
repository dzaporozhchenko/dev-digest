import type { SmartDiffRole } from '@devdigest/shared';

/**
 * Display order of the roles in Smart Diff (also the order of groups in the API
 * response). The classification priority is `ROLE_RULES` below — a different order.
 */
export const ROLE_ORDER: readonly SmartDiffRole[] = ['core', 'tests', 'wiring', 'docs', 'boilerplate'];

/** Role every path falls back to when no rule matches. */
export const FALLBACK_ROLE: SmartDiffRole = 'core';

/**
 * Classification rules, matched against the normalized posix path (`a/b/c.ts`).
 * ORDER = PRIORITY: the first rule with a matching pattern wins, so a snapshot inside
 * `__tests__/` is boilerplate, `e2e/README.md` is tests, `.claude/**\/SKILL.md` is wiring.
 *
 * Patterns are anchored and linear (no nested quantifiers) — paths are untrusted input.
 */
export const ROLE_RULES: readonly { role: SmartDiffRole; patterns: readonly RegExp[] }[] = [
  {
    role: 'boilerplate',
    patterns: [
      /\.lock$/,
      /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/,
      /(^|\/)(dist|build)\//,
      /(^|\/)__snapshots__\//,
      /\.snap$/,
      /\.generated\./,
      /\.min\.js$/,
    ],
  },
  {
    role: 'tests',
    patterns: [
      /\.(test|spec)\.[cm]?[jt]sx?$/,
      /(^|\/)(test|tests|__tests__|e2e)\//,
    ],
  },
  {
    role: 'wiring',
    patterns: [
      /(^|\/)index\.[cm]?[jt]sx?$/,
      /\.config\./,
      /(^|\/)tsconfig[^/]*\.json$/,
      /(^|\/)\.eslintrc[^/]*$/,
      /(^|\/)\.env[^/]*$/,
      /(^|\/)docker-compose[^/]*\.ya?ml$/,
      /^\.(github|claude)\//,
    ],
  },
  {
    role: 'docs',
    patterns: [
      /\.mdx?$/,
      /^docs\//,
      /(^|\/)(readme|changelog)[^/]*$/i,
      /(^|\/)license[^/]*$/i,
    ],
  },
];
