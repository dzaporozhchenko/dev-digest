import type { OnboardingReason } from '@devdigest/shared';

/** Truncate to `max` chars (ellipsis included in the budget). */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return '…'.slice(0, max);
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Map a failed model call to a reason. Every provider throws "…failed schema
 * validation" once the one standard repair step did not yield valid output;
 * everything else (HTTP error, timeout) is `llm_failed`.
 */
export function classifyLlmError(err: unknown): Extract<OnboardingReason, 'llm_failed' | 'llm_invalid'> {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /failed schema validation/i.test(msg) ? 'llm_invalid' : 'llm_failed';
}
