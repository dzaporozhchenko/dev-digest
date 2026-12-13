import type { LogLine } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";

interface RawEvent {
  t: string;
  kind: string;
  msg: string;
}

/** Map run-bus events to the LiveLogStream LogLine shape. */
export function eventsToLog(events: RawEvent[]): LogLine[] {
  return events.map((e) => ({ t: e.t, k: e.kind as LogLine["k"], m: e.msg }));
}

/** Map a persisted trace's log to the LiveLogStream LogLine shape. */
export function traceLog(trace: RunTrace | undefined): LogLine[] {
  return trace?.log.map((l) => ({ t: l.t, k: l.kind as LogLine["k"], m: l.msg })) ?? [];
}

/** Seconds-formatted duration. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** Token in→out summary (e.g. "12k→1.5k"). */
export function formatTokens(tokensIn: number, tokensOut: number): string {
  return `${(tokensIn / 1000).toFixed(0)}k→${(tokensOut / 1000).toFixed(1)}k`;
}

/**
 * Props for the Skills prompt block's attribution: "N skills · +X tokens" with
 * a per-skill breakdown on hover. Empty when the run recorded no skills meta
 * (older traces, or no skill enabled).
 */
export function specsMetaProps(
  meta: { path: string; tokens: number; via: string; truncated?: boolean }[] | null | undefined,
  format: (count: number, tokens: string) => string,
): { meta?: string; title?: string } {
  if (!meta || meta.length === 0) return {};
  const total = meta.reduce((n, m) => n + m.tokens, 0);
  return {
    meta: format(meta.length, total.toLocaleString("en-US")),
    title: meta
      .map((m) => `${m.path}: ${m.tokens.toLocaleString("en-US")} (${m.via}${m.truncated ? ", truncated" : ""})`)
      .join("\n"),
  };
}

export function skillsMetaProps(
  meta: { name: string; tokens: number }[] | null | undefined,
  format: (count: number, tokens: string) => string,
): { meta?: string; title?: string } {
  if (!meta || meta.length === 0) return {};
  const total = meta.reduce((n, m) => n + m.tokens, 0);
  return {
    meta: format(meta.length, total.toLocaleString("en-US")),
    title: meta.map((m) => `${m.name}: ${m.tokens.toLocaleString("en-US")}`).join("\n"),
  };
}
