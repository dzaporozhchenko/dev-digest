/* Pure helpers for the Project Context picker (no React). */
import type { ContextDoc } from "@devdigest/shared";

/** One row of the picker: an attached path (maybe missing from the repo) or an available doc. */
export interface PickerRow {
  path: string;
  doc: ContextDoc | null;
  attached: boolean;
  /** Position in the attached list (prompt order); -1 when not attached. */
  index: number;
}

/** Attached paths first (draft order, including ones missing from this repo), then the rest. */
export function pickerRows(docs: ContextDoc[], draft: string[]): PickerRow[] {
  const byPath = new Map(docs.map((d) => [d.path, d]));
  const attached = new Set(draft);
  return [
    ...draft.map((path, index) => ({ path, doc: byPath.get(path) ?? null, attached: true, index })),
    ...docs
      .filter((d) => !attached.has(d.path))
      .map((d) => ({ path: d.path, doc: d, attached: false, index: -1 })),
  ];
}

/** Attach (append) or detach a path. */
export function togglePath(draft: string[], path: string): string[] {
  return draft.includes(path) ? draft.filter((p) => p !== path) : [...draft, path];
}

/** Move the item at `from` to `to` (clamped); returns a new array. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return list;
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (target === from) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item as T);
  return next;
}

export function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Token cost of the attached docs that exist in this repo. */
export function attachedTokens(docs: ContextDoc[], draft: string[]): number {
  const byPath = new Map(docs.map((d) => [d.path, d.tokens]));
  return draft.reduce((n, p) => n + (byPath.get(p) ?? 0), 0);
}

/** Case-insensitive substring match on the path; blank query matches everything. */
export function matchesQuery(path: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || path.toLowerCase().includes(q);
}

/** What the attachment stores — paths only, in prompt order. */
export function serializeAttachments(draft: string[]): string {
  return ["## Project context", ...draft.map((p) => `- ${p}`)].join("\n");
}
