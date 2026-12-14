import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile } from "@devdigest/shared";
import shell from "../../../../messages/en/shell.json";
import type { DiffCommentApi } from "../comments";
import type { DiffFindingsApi } from "../findings";
import { FileCard } from "./FileCard";

afterEach(cleanup);

// new lines: 1 (ctx), 2 (add)
const FILE: PrFile = { path: "src/a.ts", additions: 1, deletions: 0, patch: "@@ -1,1 +1,2 @@\n ctx\n+added" };

const finding = (id: string, line: number, severity: FindingRecord["severity"] = "CRITICAL"): FindingRecord => ({
  id,
  severity,
  category: "bug",
  title: `Finding ${id}`,
  file: "src/a.ts",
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

const api = (findings: FindingRecord[], show = true): DiffFindingsApi => ({
  findings,
  show,
  renderFinding: (f) => <div>{f.title}</div>,
  labels: {
    severity: { CRITICAL: "blocker", WARNING: "warning", SUGGESTION: "suggestion" },
    fileDot: "Has findings",
    unanchored: (n) => `${n} finding(s) outside the shown diff`,
  },
});

const NO_COMMENTS: DiffCommentApi = {
  comments: [],
  canComment: false,
  showComments: true,
  posting: false,
  onSubmit: async () => undefined,
};

function renderCard(findings?: DiffFindingsApi, commenting?: DiffCommentApi) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ shell }}>
      <FileCard file={FILE} findings={findings} commenting={commenting} />
    </NextIntlClientProvider>,
  );
}

describe("FileCard findings", () => {
  it("shows the dot (not the comment count) and the finding under its line with a blocker label", () => {
    renderCard(api([finding("1", 2)]), NO_COMMENTS);
    expect(screen.getByTestId("file-finding-dot")).toBeTruthy();
    expect(screen.getByTestId("file-finding-dot").textContent).toBe(""); // dot carries no number
    expect(document.querySelector(".lucide-message-square")).toBeNull(); // not the GitHub comment counter
    expect(screen.getByText("Finding 1")).toBeTruthy();
    expect(screen.getByTestId("finding-severity").textContent).toContain("blocker");
    expect(screen.getByTestId("finding-stripe")).toBeTruthy();
  });

  it("keeps the finding dot separate from the GitHub comment counter when both exist", () => {
    const withComment: DiffCommentApi = {
      ...NO_COMMENTS,
      comments: [
        {
          id: 1,
          path: "src/a.ts",
          line: 1,
          original_line: 1,
          side: "RIGHT",
          body: "human comment",
          user: "someone",
          created_at: "2026-01-01T00:00:00Z",
          html_url: "https://example.invalid/c/1",
          in_reply_to_id: null,
          is_outdated: false,
        },
      ],
    };
    renderCard(api([finding("1", 2), finding("2", 2, "WARNING")]), withComment);
    const counter = document.querySelector(".lucide-message-square");
    expect(counter).not.toBeNull(); // positive control: the counter does render with a comment
    expect(counter!.parentElement!.textContent).toBe("1"); // counts the human comment, not the 2 findings
    const dot = screen.getByTestId("file-finding-dot");
    expect(dot.textContent).toBe("");
    expect(dot.contains(counter)).toBe(false);
  });

  it("puts a finding whose line is not in the patch in a block at the end of the file", () => {
    renderCard(api([finding("9", 99)]));
    expect(screen.getByText("1 finding(s) outside the shown diff")).toBeTruthy();
    expect(screen.getByText("Finding 9")).toBeTruthy();
    expect(screen.queryByTestId("finding-stripe")).toBeNull();
  });

  it("show=false hides the cards but keeps the stripe and severity label", () => {
    renderCard(api([finding("1", 2), finding("9", 99)], false));
    expect(screen.queryByText("Finding 1")).toBeNull();
    expect(screen.queryByText("Finding 9")).toBeNull();
    expect(screen.getByTestId("finding-stripe")).toBeTruthy();
    expect(screen.getByTestId("finding-severity")).toBeTruthy();
  });

  it("has no dot or stripe without findings", () => {
    renderCard(api([]));
    expect(screen.queryByTestId("file-finding-dot")).toBeNull();
    expect(screen.queryByTestId("finding-stripe")).toBeNull();
  });
});

describe("FileCard deep-link target", () => {
  const BIG: PrFile = { ...FILE, additions: 500 };
  const renderTarget = (focusLine: number | null | undefined, file: PrFile = FILE, collapsed?: boolean) =>
    render(
      <NextIntlClientProvider locale="en" messages={{ shell }}>
        <FileCard file={file} focusLine={focusLine} collapsed={collapsed} />
      </NextIntlClientProvider>,
    );

  it("AC-31: scrolls to and highlights the target line, then drops the highlight", () => {
    vi.useFakeTimers();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderTarget(2);
    const row = document.querySelector<HTMLElement>('[data-new-line="2"]')!;
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
    expect(scroll.mock.instances[0]).toBe(row);
    expect(row.style.outline).toContain("var(--accent)");
    act(() => void vi.advanceTimersByTime(2500));
    expect(row.style.outline).toBe("");
    vi.useRealTimers();
  });

  it("AC-31: a line that is not rendered falls back to the file header", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderTarget(99);
    expect(scroll.mock.instances[0]).toBe(screen.getByTestId("file-header"));
  });

  it("AC-30: target opens a card that would start collapsed (size or collapsed group)", () => {
    Element.prototype.scrollIntoView = vi.fn();
    renderTarget(null, BIG, true);
    expect(screen.getByText("added")).toBeTruthy();
  });

  it("non-target card stays collapsed", () => {
    renderTarget(undefined, BIG, true);
    expect(screen.queryByText("added")).toBeNull();
  });
});
