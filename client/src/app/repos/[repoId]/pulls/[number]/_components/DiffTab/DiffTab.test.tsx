import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrFile } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";

let query = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(query) }));
vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrReviews: () => ({ data: [] }),
  useFindingAction: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/lib/hooks/smart-diff", () => ({ useSmartDiff: () => ({ data: undefined }) }));

import { DiffTab } from "./DiffTab";

afterEach(cleanup);

const FILES: PrFile[] = [{ path: "src/a.ts", additions: 1, deletions: 0, patch: "@@ -1,1 +1,2 @@\n ctx\n+added" }];

const renderTab = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <DiffTab prId="p" filesCount={1} additions={1} deletions={0} files={FILES} />
    </NextIntlClientProvider>,
  );

describe("DiffTab deep link", () => {
  it("AC-34: ?file&line scrolls to that line", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    query = "tab=diff&file=src%2Fa.ts&line=2";
    renderTab();
    expect(scroll.mock.instances[0]).toBe(document.querySelector('[data-new-line="2"]'));
  });

  it("AC-33: a file not in the diff shows a status message above the normal diff", () => {
    query = "tab=diff&file=src%2Fnope.ts&line=2";
    renderTab();
    expect(screen.getByRole("status").textContent).toBe("File not in this PR’s diff");
    expect(screen.getByText("src/a.ts")).toBeTruthy();
  });
});
