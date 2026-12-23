import type { EvalExpectation } from "@devdigest/shared";

export const formatExpectations = (e: EvalExpectation[]): string => JSON.stringify(e, null, 2);

/** Valid = parses to a JSON array. Shape/semantics are validated by the server (AC-11…13). */
export function parseExpectations(text: string): EvalExpectation[] | null {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? (v as EvalExpectation[]) : null;
  } catch {
    return null;
  }
}

/** Append a template expectation; replaces the text when it is not a valid array. */
export function appendSkeleton(text: string, skeleton: EvalExpectation): string {
  return formatExpectations([...(parseExpectations(text) ?? []), skeleton]);
}

export type DiffLineKind = "add" | "del" | "hunk" | "ctx";

export function diffLineKind(l: string): DiffLineKind {
  if (l.startsWith("+") && !l.startsWith("+++")) return "add";
  if (l.startsWith("-") && !l.startsWith("---")) return "del";
  if (l.startsWith("@@")) return "hunk";
  return "ctx";
}
