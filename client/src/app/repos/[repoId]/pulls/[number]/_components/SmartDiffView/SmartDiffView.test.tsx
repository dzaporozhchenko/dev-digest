import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile, SmartDiff } from "@devdigest/shared";
import type { DiffFindingsApi, DiffTarget } from "@/components/diff-viewer";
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
      <SmartDiffView
        files={FILES}
        smartDiff={SMART}
        findings={api(props.findings)}
        reviewCount={props.reviewCount}
        totals={{ files: 5, additions: 247, deletions: 38 }}
      />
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

  it("groups are accordions: docs and boilerplate start collapsed, the lock file lives in boilerplate", () => {
    renderView({ findings: NO_FINDINGS, reviewCount: 0 });
    const header = (role: string) => screen.getByTestId(`group-header-${role}`);
    const section = (role: string) => header(role).closest("section")!;
    expect(header("core").getAttribute("aria-expanded")).toBe("true");
    expect(header("tests").getAttribute("aria-expanded")).toBe("true");
    expect(header("docs").getAttribute("aria-expanded")).toBe("false");
    expect(header("boilerplate").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("pnpm-lock.yaml")).toBeNull();

    fireEvent.click(header("boilerplate"));
    expect(header("boilerplate").getAttribute("aria-expanded")).toBe("true");
    expect(within(section("boilerplate")).getByText("pnpm-lock.yaml")).toBeTruthy();
    // its card starts collapsed (no findings) — header only, no code lines
    expect(within(section("boilerplate")).queryByText("added")).toBeNull();

    fireEvent.click(header("core"));
    expect(header("core").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("src/a.ts")).toBeNull();
    fireEvent.keyDown(header("core"), { key: "Enter" });
    expect(header("core").getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps ● N visible on a collapsed group and opens a finding-carrying card inside it", () => {
    renderView({ findings: [finding("9", "README.md", 2)], reviewCount: 1 });
    const docs = screen.getByTestId("group-header-docs");
    expect(docs.getAttribute("aria-expanded")).toBe("false");
    expect(within(docs).getByTitle("1 file(s) with findings").textContent).toBe("1");
    fireEvent.click(docs);
    expect(within(docs.closest("section")!).getByText("Title 9")).toBeTruthy();
  });

  it("an empty group is not expandable", () => {
    renderView({ findings: NO_FINDINGS, reviewCount: 0 });
    const wiring = screen.getByTestId("group-header-wiring");
    fireEvent.click(wiring);
    expect(wiring.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows the role label, its description and the PR summary", () => {
    renderView({ findings: NO_FINDINGS, reviewCount: 0 });
    const core = within(screen.getByTestId("group-header-core"));
    expect(core.getByText("Core logic")).toBeTruthy();
    expect(core.getByText(/review closely/)).toBeTruthy();
    expect(screen.getByText("+247")).toBeTruthy();
    expect(screen.getByText("−38")).toBeTruthy();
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
    expect(screen.getByRole("button", { name: "Smart order" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.getByRole("button", { name: "Original order" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Smart order" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryAllByTestId(/^group-header-/)).toHaveLength(0);
    const paths = screen.getAllByText(/\.(ts|md|yaml)$/).map((el) => el.textContent);
    expect(paths).toEqual(FILES.map((f) => f.path));
  });
});

describe("SmartDiffView deep-link target", () => {
  const view = (smartDiff: SmartDiff | undefined, target: DiffTarget) => (
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <SmartDiffView
        files={FILES}
        smartDiff={smartDiff}
        findings={api([])}
        reviewCount={0}
        totals={{ files: 5, additions: 1, deletions: 0 }}
        target={target}
      />
    </NextIntlClientProvider>
  );

  it("AC-30: expands the docs group even when smartDiff arrives after the target; user can collapse again", () => {
    Element.prototype.scrollIntoView = vi.fn();
    const target = { file: "README.md", line: 2 };
    const { rerender } = render(view(undefined, target));
    rerender(view(SMART, target));
    const header = screen.getByTestId("group-header-docs");
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(within(header.closest("section")!).getByText("added")).toBeTruthy();
    fireEvent.click(header);
    expect(header.getAttribute("aria-expanded")).toBe("false");
  });

  it("AC-30: Original order still finds and opens the target", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(view(SMART, { file: "pnpm-lock.yaml", line: null }));
    scroll.mockClear();
    fireEvent.click(screen.getByText("Original order"));
    const header = screen.getByText("pnpm-lock.yaml").closest('[data-testid="file-header"]');
    expect(scroll.mock.instances).toContain(header);
  });
});
