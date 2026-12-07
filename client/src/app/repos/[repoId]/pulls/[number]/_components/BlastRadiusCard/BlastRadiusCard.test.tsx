import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BlastRadiusResponse } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/blast.json";
import { BlastRadiusCard } from "./BlastRadiusCard";

const resync = vi.fn();
let blastState: { data: BlastRadiusResponse | undefined; isLoading: boolean; isError: boolean };
const HISTORY = { data: { history: [] }, isLoading: false };

vi.mock("@/lib/hooks", () => ({
  useBlastRadius: () => blastState,
  useResyncRepoIntel: () => ({ mutate: resync, isPending: false, isError: false }),
  usePrHistory: () => HISTORY,
}));

const BASE: BlastRadiusResponse = {
  changed_symbols: [
    { name: "rateLimit", file: "src/limit.ts", kind: "function" },
    { name: "Bucket", file: "src/limit.ts", kind: "class" },
  ],
  downstream: [
    {
      symbol: "rateLimit",
      callers: [
        { name: "handler", file: "src/api/a.ts", line: 12 },
        { name: "job", file: "src/jobs/b.ts", line: 5 },
      ],
      endpoints_affected: ["GET /things"],
      crons_affected: ["0 * * * *"],
    },
    { symbol: "Bucket", callers: [{ name: "init", file: "src/c.ts", line: 3 }], endpoints_affected: [], crons_affected: [] },
  ],
  summary: "s",
  degraded: false,
  reason: null,
  repo_id: "repo-1",
  repo_full_name: "acme/api",
  head_sha: "head",
  link_sha: "indexsha",
  impacted_endpoints: ["GET /things"],
  caller_facts: {},
  stats: { symbols: 2, callers: 3, endpoints: 1, crons: 1 },
  limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
};
const NO_CALLERS: BlastRadiusResponse = {
  ...BASE,
  downstream: [{ symbol: "rateLimit", callers: [], endpoints_affected: [], crons_affected: [] }],
  stats: { symbols: 1, callers: 0, endpoints: 0, crons: 0 },
};
const DEGRADED: BlastRadiusResponse = { ...BASE, degraded: true, reason: "index_partial" };

function renderCard() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
        <BlastRadiusCard prId="pr-1" headSha="head" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const set = (data: BlastRadiusResponse | undefined, extra = {}) => {
  blastState = { data, isLoading: false, isError: false, ...extra };
};

afterEach(() => {
  cleanup();
  resync.mockReset();
});

describe("BlastRadiusCard", () => {
  it("shows stats, caller links pinned to the index sha, and endpoint/cron chips (first symbol open)", () => {
    set(BASE);
    renderCard();
    expect(screen.getByText("Blast radius")).toBeTruthy();
    expect(screen.getByText("cron/jobs")).toBeTruthy();
    const link = screen.getByRole("link", { name: "src/api/a.ts:12" });
    expect(link.getAttribute("href")).toBe("https://github.com/acme/api/blob/indexsha/src/api/a.ts#L12");
    expect(screen.getByText("GET /things")).toBeTruthy();
    expect(screen.getByText("0 * * * *")).toBeTruthy();
    expect(screen.getByText("rateLimit()")).toBeTruthy();
    expect(screen.getByText("Bucket")).toBeTruthy(); // class: no "()"
    expect(screen.queryByText("src/c.ts:3")).toBeNull(); // collapsed
    expect(screen.getByText("Up to 20 callers shown")).toBeTruthy();
  });

  it("collapses and expands a symbol", () => {
    set(BASE);
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Collapse rateLimit" }));
    expect(screen.queryByRole("link", { name: "src/api/a.ts:12" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand Bucket" }));
    expect(screen.getByRole("link", { name: "src/c.ts:3" })).toBeTruthy();
  });

  it("switches to the graph view", () => {
    set(BASE);
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "graph" }));
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "graph" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("folds symbols without callers into one collapsed row, out of the tree and graph", () => {
    set({
      ...BASE,
      downstream: [
        ...BASE.downstream,
        { symbol: "unusedHelper", callers: [], endpoints_affected: [], crons_affected: [] },
        { symbol: "deadCode", callers: [], endpoints_affected: [], crons_affected: [] },
      ],
    });
    renderCard();
    expect(screen.queryByText("0 callers")).toBeNull();
    expect(screen.queryByText("unusedHelper")).toBeNull();
    const toggle = screen.getByRole("button", { name: "2 symbols without callers" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByText("unusedHelper")).toBeTruthy();
    expect(screen.getByText("deadCode")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "graph" }));
    expect(screen.queryByText("deadCode")).toBeNull(); // graph chips: symbols with callers only
    expect(screen.getAllByText("rateLimit").length).toBeGreaterThan(0);
  });

  it("says so when there are no downstream callers", () => {
    set(NO_CALLERS);
    renderCard();
    expect(screen.getByText("1 changed symbol(s), no downstream callers found.")).toBeTruthy();
  });

  it("empty PR shows the empty text", () => {
    set({ ...BASE, downstream: [], changed_symbols: [] });
    renderCard();
    expect(screen.getByText("No changed symbols found in this PR.")).toBeTruthy();
  });

  it("degraded: badge with reason and a Resync button that triggers the mutation", () => {
    set(DEGRADED);
    renderCard();
    expect(screen.getByText(/Index incomplete/)).toBeTruthy();
    expect(screen.getByText(/The index is partial/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resync" }));
    expect(resync).toHaveBeenCalledTimes(1);
  });

  it("load error shows an alert; loading renders nothing", () => {
    set(undefined, { isError: true });
    renderCard();
    expect(screen.getByRole("alert").textContent).toBe("Could not load the blast radius.");
    cleanup();
    set(undefined, { isLoading: true });
    const { container } = renderCard();
    expect(container.innerHTML).toBe("");
  });
});
