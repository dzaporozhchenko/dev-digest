import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ToolError } from './errors.ts';

/** Response budget in characters (~7–8k tokens); keeps replies well under 10k tokens. */
export const MAX_RESPONSE_CHARS = 30_000;

/** Success: the same JSON as `structuredContent` and as a text block (for clients that read only text). */
export function toolResult(data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

/** Expected failure: `isError: true` with an actionable message. */
export function toolError(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

export function truncateText(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Validate raw tool arguments with Zod 4; failures become one actionable ToolError. */
export function parseArgs<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const r = schema.safeParse(raw ?? {});
  if (r.success) return r.data;
  const msg = r.error.issues
    .slice(0, 5)
    .map((i) => `${i.path.length ? i.path.join('.') : 'arguments'}: ${i.message}`)
    .join('; ');
  throw new ToolError(`Invalid arguments — ${msg}`, 'invalid_arguments');
}

// ---- severity ----------------------------------------------------------------

export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
export type SeverityName = (typeof SEVERITIES)[number];

/** Lower = more severe. */
export const severityRank = (s: string): number => {
  const i = SEVERITIES.indexOf(s as SeverityName);
  return i === -1 ? SEVERITIES.length : i;
};

/** True when `s` is at least as severe as `min`. */
export const meetsMinSeverity = (s: string, min: SeverityName): boolean => severityRank(s) <= severityRank(min);

// ---- budget --------------------------------------------------------------------

/**
 * Keep as many leading `items` as fit `maxChars` when serialised inside the
 * response built by `render(items)`. The caller supplies ordering (most
 * important first), so the tail is what gets cut.
 */
export function fitToBudget<T>(
  items: T[],
  render: (kept: T[]) => Record<string, unknown>,
  maxChars: number = MAX_RESPONSE_CHARS,
): { items: T[]; truncated: boolean } {
  let kept = items;
  while (kept.length > 0 && JSON.stringify(render(kept)).length > maxChars) {
    kept = kept.slice(0, kept.length - Math.max(1, Math.ceil(kept.length * 0.2)));
  }
  return { items: kept, truncated: kept.length < items.length };
}
