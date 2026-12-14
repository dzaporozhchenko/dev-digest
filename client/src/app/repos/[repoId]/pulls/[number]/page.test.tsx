import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import brief from "../../../../../../messages/en/brief.json";
import prReview from "../../../../../../messages/en/prReview.json";
import shell from "../../../../../../messages/en/shell.json";

const replace = vi.fn();
const PATCH = "@@ -1,1 +1,2 @@\n ctx\n+added";
const FILES = ["src/a.ts", "README.md"].map((path) => ({ path, additions: 1, deletions: 0, patch: PATCH }));
const sf = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] as number[] });
const SMART = {
  groups: [
    { role: "core", files: [sf("src/a.ts")] },
    { role: "docs", files: [sf("README.md")] },
  ],
  split_suggestion: { too_big: false, total_lines: 2, proposed_splits: [] },
};
let query = "";
vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "r", number: "7" }),
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock("../../../../../components/app-shell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("./_components/PrDetailHeader", () => ({
  PR_HEADER_HEIGHT_VAR: "--pr-header-h",
  PrDetailHeader: ({ onSetTab }: any) => <button onClick={() => onSetTab("overview")}>to-overview</button>,
}));
vi.mock("./_components/PrBriefSection", () => ({
  PrBriefSection: ({ onOpenInDiff }: any) => <button onClick={() => onOpenInDiff("src/a.ts", 2)}>focus</button>,
}));
vi.mock("./_components/OverviewTab", async () => {
  const { PrBriefSection } = await import("./_components/PrBriefSection");
  return { OverviewTab: (p: any) => <PrBriefSection {...p} /> };
});
let smart: any;
vi.mock("@/lib/hooks/smart-diff", () => ({ useSmartDiff: () => ({ data: smart }) }));
vi.mock("./_components/FindingsTab", () => ({ FindingsTab: () => <div /> }));
vi.mock("./_components/RunTraceDrawer", () => ({ default: () => null }));
vi.mock("@/components/repo-not-found", () => ({ RepoNotFound: () => null }));
vi.mock("../../../../../lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: null }),
  useRepoNotFound: () => false,
}));
vi.mock("../../../../../lib/hooks", () => ({
  usePulls: () => ({ data: [{ id: "p", number: 7 }], isLoading: false }),
  usePullDetail: () => ({ data: { number: 7, body: null, head_sha: "h", files: FILES, files_count: 2, additions: 2, deletions: 0, commits: [], status: "open" }, isLoading: false }),
}));
vi.mock("../../../../../lib/hooks/reviews", () => ({
  usePrReviews: () => ({ data: [], refetch: vi.fn() }),
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useFindingAction: () => ({ isPending: false, mutate: vi.fn() }),
  useCancelRun: () => ({}),
  usePrActiveRuns: () => ({ data: [] }),
  usePrRuns: () => ({ data: [] }),
  useDeleteRun: () => ({}),
}));

import PRDetailPage from "./page";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

afterEach(() => {
  cleanup();
  replace.mockReset();
});

const ui = () => (
  <QueryClientProvider client={new QueryClient()}>
    <NextIntlClientProvider locale="en" messages={{ brief, prReview, shell }}>
      <PRDetailPage />
    </NextIntlClientProvider>
  </QueryClientProvider>
);
const renderPage = () => render(ui());

describe("PR detail page deep link", () => {
  it("AC-30: focus click replaces URL with tab=diff&file&line", () => {
    query = "";
    renderPage();
    fireEvent.click(screen.getByText("focus"));
    expect(replace).toHaveBeenCalledWith("/repos/r/pulls/7?tab=diff&file=src%2Fa.ts&line=2");
  });

  it("AC-30/34: click focus -> URL -> reload with late smart-diff expands group and scrolls to the line", () => {
    smart = undefined;
    query = "";
    renderPage();
    fireEvent.click(screen.getByText("focus"));
    cleanup();
    query = new URL(replace.mock.calls[0]![0], "http://x").searchParams.toString();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { rerender } = render(ui());
    smart = SMART;
    rerender(ui());
    expect(screen.getByTestId("group-header-core").getAttribute("aria-expanded")).toBe("true");
    expect(scroll.mock.instances).toContain(document.querySelector('[data-new-line="2"]') ?? undefined);
  });

  it("AC-31: Original order still opens the target file", () => {
    smart = SMART;
    query = "tab=diff&file=README.md";
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderPage();
    scroll.mockClear();
    fireEvent.click(screen.getByText("Original order"));
    expect(scroll.mock.instances).toContain(screen.getByText("README.md").closest('[data-testid="file-header"]'));
  });

  it("AC-34: switching tab drops file/line", () => {
    query = "tab=diff&file=src%2Fa.ts&line=2";
    renderPage();
    fireEvent.click(screen.getByText("to-overview"));
    expect(replace).toHaveBeenCalledWith("/repos/r/pulls/7?tab=overview");
  });
});
