import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrHistoryResponse } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/blast.json";
import { PriorPrsAccordion } from "./PriorPrsAccordion";

let state: { data: PrHistoryResponse | undefined; isLoading: boolean };
vi.mock("@/lib/hooks", () => ({ usePrHistory: () => state }));

const LIST: PrHistoryResponse = {
  history: [
    {
      pr_number: 7,
      title: "Harden the limiter",
      merged_at: "2026-11-02T10:00:00Z",
      author: "ana",
      files_overlap: ["src/a.ts", "src/b.ts"],
      notes: "",
    },
  ],
};
const EMPTY: PrHistoryResponse = { history: [] };

function renderIt() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <PriorPrsAccordion prId="pr-1" headSha="h" repoFullName="acme/api" />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe("PriorPrsAccordion", () => {
  it("is collapsed by default and lists PRs with a GitHub link when opened", () => {
    state = { data: LIST, isLoading: false };
    renderIt();
    expect(screen.queryByText("Harden the limiter")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Prior PRs/ }));
    expect(screen.getByText("Harden the limiter")).toBeTruthy();
    expect(screen.getByRole("link", { name: "#7" }).getAttribute("href")).toBe("https://github.com/acme/api/pull/7");
    expect(screen.getByText("2 files overlap")).toBeTruthy();
  });

  it("shows the empty text when there is no history", () => {
    state = { data: EMPTY, isLoading: false };
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: /Prior PRs/ }));
    expect(screen.getByText("No earlier PRs found for these files.")).toBeTruthy();
  });

  it("renders nothing while loading", () => {
    state = { data: undefined, isLoading: true };
    const { container } = renderIt();
    expect(container.innerHTML).toBe("");
  });
});
