import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiff } from "@devdigest/shared";
import { filesWithFindings, groupFiles, latestFindings } from "./helpers";

const finding = (id: string, file: string, line = 1): FindingRecord => ({
  id,
  severity: "WARNING",
  category: "bug",
  title: id,
  file,
  start_line: line,
  end_line: line,
  rationale: "r",
  suggestion: null,
  confidence: 0.9,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r",
  accepted_at: null,
  dismissed_at: null,
});

const review = (id: string, agent: string | null, kind: "review" | "summary", findings: FindingRecord[]) =>
  ({ id, agent_id: agent, kind, findings }) as unknown as ReviewRecord;

const file = (path: string): PrFile => ({ path, additions: 1, deletions: 0, patch: null });

const SMART: SmartDiff = {
  groups: [
    { role: "core", files: [{ path: "src/a.ts", additions: 1, deletions: 0, finding_lines: [] }] },
    { role: "tests", files: [] },
    { role: "wiring", files: [] },
    { role: "docs", files: [{ path: "README.md", additions: 1, deletions: 0, finding_lines: [] }] },
    { role: "boilerplate", files: [{ path: "pnpm-lock.yaml", additions: 1, deletions: 0, finding_lines: [] }] },
  ],
  split_suggestion: { too_big: false, total_lines: 3, proposed_splits: [] },
};

describe("latestFindings", () => {
  it("keeps only the newest review of each agent (input is newest-first) and ignores summaries", () => {
    const out = latestFindings([
      review("new-a", "A", "review", [finding("f-new", "x.ts")]),
      review("sum", "A", "summary", [finding("f-sum", "x.ts")]),
      review("old-a", "A", "review", [finding("f-old", "x.ts")]),
      review("b", "B", "review", [finding("f-b", "y.ts")]),
    ]);
    expect(out.map((f) => f.id)).toEqual(["f-new", "f-b"]);
  });

  it("handles undefined", () => {
    expect(latestFindings(undefined)).toEqual([]);
  });
});

describe("groupFiles", () => {
  it("orders groups as in the response and files as given (GitHub order) within a group", () => {
    const smart: SmartDiff = {
      ...SMART,
      groups: SMART.groups.map((g) =>
        g.role === "core"
          ? { ...g, files: [{ path: "src/z.ts", additions: 1, deletions: 0, finding_lines: [] }, { path: "src/a.ts", additions: 1, deletions: 0, finding_lines: [] }] }
          : g,
      ),
    };
    const groups = groupFiles([file("README.md"), file("src/z.ts"), file("src/a.ts")], smart);
    expect(groups.map((g) => g.role)).toEqual(["core", "tests", "wiring", "docs", "boilerplate"]);
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["src/z.ts", "src/a.ts"]);
    expect(groups[3]!.files.map((f) => f.path)).toEqual(["README.md"]);
  });

  it("puts a path unknown to the response into core", () => {
    const groups = groupFiles([file("src/a.ts"), file("src/new.ts")], SMART);
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["src/a.ts", "src/new.ts"]);
  });
});

describe("filesWithFindings", () => {
  it("counts files, not findings (2 files / 5 findings → 2)", () => {
    const group = { role: "core" as const, files: [file("a.ts"), file("b.ts"), file("c.ts")] };
    const fs = [
      finding("1", "a.ts"),
      finding("2", "a.ts", 2),
      finding("3", "a.ts", 3),
      finding("4", "b.ts"),
      finding("5", "b.ts", 2),
    ];
    expect(filesWithFindings(group, fs)).toBe(2);
  });
});
