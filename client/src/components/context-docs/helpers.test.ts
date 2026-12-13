import { describe, it, expect } from "vitest";
import type { ContextDoc } from "@devdigest/shared";
import {
  attachedTokens,
  matchesQuery,
  moveItem,
  pickerRows,
  sameList,
  serializeAttachments,
  togglePath,
} from "./helpers";

const doc = (path: string, tokens = 10): ContextDoc => {
  const name = path.split("/").pop()!;
  return { path, name, dir: path.slice(0, path.length - name.length), type: "docs", size: 100, tokens };
};
const DOCS = [doc("docs/a.md", 10), doc("docs/b.md", 20), doc("specs/c.md", 30)];

describe("context-docs helpers", () => {
  it("pickerRows puts attached paths first in saved order, keeps missing ones, then the rest", () => {
    const rows = pickerRows(DOCS, ["specs/c.md", "gone.md"]);
    expect(rows.map((r) => [r.path, r.attached, r.index, r.doc?.path ?? null])).toEqual([
      ["specs/c.md", true, 0, "specs/c.md"],
      ["gone.md", true, 1, null],
      ["docs/a.md", false, -1, "docs/a.md"],
      ["docs/b.md", false, -1, "docs/b.md"],
    ]);
  });

  it("togglePath appends when absent and removes when present", () => {
    expect(togglePath(["a"], "b")).toEqual(["a", "b"]);
    expect(togglePath(["a", "b"], "a")).toEqual(["b"]);
  });

  it("moveItem reorders, clamps, and returns the same list for no-ops", () => {
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 0, 9)).toEqual(["b", "a"]);
    const l = ["a", "b"];
    expect(moveItem(l, 0, -1)).toBe(l);
    expect(moveItem(l, 5, 0)).toBe(l);
  });

  it("sameList compares order-sensitively", () => {
    expect(sameList(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameList(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameList(["a"], ["a", "b"])).toBe(false);
  });

  it("attachedTokens sums only docs present in the repo", () => {
    expect(attachedTokens(DOCS, ["docs/a.md", "specs/c.md", "gone.md"])).toBe(40);
  });

  it("matchesQuery is case-insensitive, trimmed, and blank matches all", () => {
    expect(matchesQuery("Docs/Arch.md", "  arch ")).toBe(true);
    expect(matchesQuery("docs/a.md", "zzz")).toBe(false);
    expect(matchesQuery("docs/a.md", "   ")).toBe(true);
  });

  it("serializeAttachments emits the heading then one bullet per path in order", () => {
    expect(serializeAttachments(["b.md", "a.md"])).toBe("## Project context\n- b.md\n- a.md");
    expect(serializeAttachments([])).toBe("## Project context");
  });
});
