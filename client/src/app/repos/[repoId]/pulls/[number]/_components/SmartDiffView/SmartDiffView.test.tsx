import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile, SmartDiff } from "@devdigest/shared";
import type { DiffFindingsApi } from "@/components/diff-viewer";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";
import { SmartDiffView } from "./SmartDiffView";

afterEach(cleanup);

const PATCH = "@@ -1,1 +1,2 @@\n ctx\n+added";
const file = (path: string): PrFile => ({ path, additions: 1, deletions: 0, patch: PATCH });
const sf = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] as number[] });

// GitHub order: lock first, then docs, then core, then tests
const FILES = [file("pnpm-lock.yaml"), file("README.md"), file("src/b.ts"), file("src/a.ts"), file("src/a.test.ts")];

const SMART: SmartDiff = {
  groups: [
    { role: "core", files: [sf("src/a.ts"), sf("src/b.ts")] },
    { role: "tests", files: [sf("src/a.test.ts")] },
    { role: "wiring", files: [] },
    { role: "docs", files: [sf("README.md")] },
    { role: "boilerplate", files: [sf("pnpm-lock.yaml")] },
  ],
  split_suggestion: { too_big: false, total_lines: 5, proposed_splits: [] },
};

const finding = (id: string, path: string, line: number): FindingRecord => ({
  id,
  severity: "CRITICAL",
  category: "bug",
  title: `Title ${id}`,
  file: path,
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

const api = (findings: FindingRecord[]): DiffFindingsApi => ({
  findings,
  show: true,
  renderFinding: (f) => <div>{f.title}</div>,
  labels: {
    severity: { CRITICAL: "blocker", WARNING: "warning", SUGGESTION: "suggestion" },
    fileDot: "Has findings",
    unanchored: (n) => `${n} outside`,
  },
});

const NO_FINDINGS: FindingRecord[] = [];
const TWO_FILES = [
  finding("1", "src/a.ts", 2),
  finding("2", "src/a.ts", 2),
  finding("3", "src/b.ts", 2),
  finding("4", "src/a.ts", 1),
  finding("5", "src/b.ts", 1),
];

function renderView(props: { findings: FindingRecord[]; reviewCount: number }) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <SmartDiffView files={FILES} smartDiff={SMART} findings={api(props.findings)} reviewCount={props.reviewCount} />
    </NextIntlClientProvider>,
  );
}

const roles = () =>
  screen.getAllByTestId(/^group-header-/).map((el) => el.getAttribute("data-testid")!.replace("group-header-", ""));

describe("SmartDiffView", () => {
  it("shows five group headers in role order with file counts", () => {
    renderView({ findings: NO_FINDINGS, reviewCount: 0 });
    expect(roles()).toEqual(["core", "tests", "wiring", "docs", "boilerplate"]);
    expect(within(screen.getByTestId("group-header-core")).getByText("2 files")).toBeTruthy();
    expect(within(screen.getByTestId("group-header-wiring")).getByText("0 files")).toBeTruthy();
  });

  it("starts docs and boilerplate collapsed, the rest open; lock file lives in boilerplate", () => {
    renderView({ findings: NO_FINDINGS, reviewCount: 0 });
    expect(screen.getByTestId("group-header-core").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("group-header-tests").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("group-header-docs").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("group-header-boilerplate").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("pnpm-lock.yaml")).toBeNull();
    fireEvent.click(screen.getByTestId("group-header-boilerplate"));
    expect(screen.getByText("pnpm-lock.yaml")).toBeTruthy();
    expect(within(screen.getByTestId("group-header-boilerplate").closest("section")!).getByText("pnpm-lock.yaml")).toBeTruthy();
  });

  it("shows ● N = files with findings on the group header after a review", () => {
    renderView({ findings: TWO_FILES, reviewCount: 1 });
    const core = within(screen.getByTestId("group-header-core"));
    expect(core.getByTitle("2 file(s) with findings").textContent).toBe("2");
    expect(within(screen.getByTestId("group-header-tests")).queryByTitle(/with findings/)).toBeNull();
  });

  it("shows the empty state, and no counters, before any review", () => {
    renderView({ findings: NO_FINDINGS, reviewCount: 0 });
    expect(screen.getByText(/No review has run yet/)).toBeTruthy();
    expect(screen.queryByTitle(/with findings/)).toBeNull();
  });

  it("Original order lists files in the given (GitHub) order without groups", () => {
    renderView({ findings: NO_FINDINGS, reviewCount: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.queryAllByTestId(/^group-header-/)).toHaveLength(0);
    const paths = screen.getAllByText(/\.(ts|md|yaml)$/).map((el) => el.textContent);
    expect(paths).toEqual(FILES.map((f) => f.path));
  });
});
