import type { EvalExpectation } from "@devdigest/shared";

/** Template inserted by "Finding skeleton". */
export const SKELETON: EvalExpectation = {
  kind: "must_find",
  file: "path/to/file.ts",
  start_line: 1,
  end_line: 1,
  title: "Finding title",
  severity: "warning",
  category: "bug",
};

export type EditorTab = "diff" | "meta";
