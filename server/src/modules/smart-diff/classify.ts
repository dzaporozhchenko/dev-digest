import type { SmartDiffRole } from '@devdigest/shared';
import { FALLBACK_ROLE, ROLE_RULES } from './constants.js';

/** Pure, I/O-free file → role classification (reused later as a pre-prompt filter). */
export function classifyFile(path: string): SmartDiffRole {
  const p = path.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  for (const rule of ROLE_RULES) {
    if (rule.patterns.some((re) => re.test(p))) return rule.role;
  }
  return FALLBACK_ROLE;
}
