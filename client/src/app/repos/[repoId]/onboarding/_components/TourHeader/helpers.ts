export type AgoParts = { key: "now" | "minutes" | "hours" | "days"; n: number };

/** Coarse relative time ("2h ago" style) split into an i18n key and a count. */
export function agoParts(iso: string, now: number = Date.now()): AgoParts {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return { key: "now", n: 0 };
  if (min < 60) return { key: "minutes", n: min };
  const hours = Math.floor(min / 60);
  if (hours < 24) return { key: "hours", n: hours };
  return { key: "days", n: Math.floor(hours / 24) };
}

export function fmtInt(n: number): string {
  return n.toLocaleString("en-US");
}
