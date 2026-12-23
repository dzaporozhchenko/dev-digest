import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/evalsTab.json";

const startMutate = vi.fn();
let cases: unknown[] = [];
let runs: unknown[] = [];

vi.mock("@/lib/hooks/eval", () => ({
  useEvalCases: () => ({ data: cases, isLoading: false, isError: false }),
  useEvalRuns: () => ({ data: runs }),
  useStartEvalRun: () => ({ mutate: startMutate, isPending: false }),
  useDeleteEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/eval-case-editor", () => ({ EvalCaseEditor: () => <div>editor</div> }));

import { EvalsTab } from "./EvalsTab";

const exp = (kind: string) => ({ kind, file: "a.ts", start_line: 1, end_line: 2 });
const mkCase = (id: string, last: unknown) => ({
  id,
  name: `case-${id}`,
  expectations: [exp("must_find"), exp("must_find"), exp("must_not_flag")],
  last_result: last,
});
const mkRun = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  status: "done",
  started_at: `2026-01-0${id}T10:00:00Z`,
  agent_version: Number(id),
  model: "m",
  dataset_version: "d1",
  cases_total: 3,
  cases_completed: 3,
  recall: 0.5,
  precision: 0.9,
  citation_rate: null,
  invalid_citations: 0,
  passed: 2,
  cost_usd: 0.1,
  ...over,
});
function renderTab() {
  render(
    <NextIntlClientProvider locale="en" messages={{ evalsTab: messages }}>
      <EvalsTab agent={{ id: "ag1", name: "Sec" } as Agent} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  startMutate.mockReset();
  cases = [];
  runs = [];
});
afterEach(cleanup);

describe("EvalsTab", () => {
  it("AC-15: shows passing badge, expectation summary and result lines", () => {
    cases = [mkCase("1", { status: "pass", summary: "must_find 2/2 · must_not_flag ok" }), mkCase("2", null)];
    renderTab();
    // 1 of 2 cases passed in its latest run
    expect(screen.getByText("1 / 2 passing")).toBeTruthy();
    // expectation summary per case
    expect(screen.getAllByText("2 must_find · 1 must_not_flag")).toHaveLength(2);
    // result line from last run, and "never run" for the other
    expect(screen.getByText("must_find 2/2 · must_not_flag ok")).toBeTruthy();
    expect(screen.getByText("never run")).toBeTruthy();
    // status icons carry accessible names
    expect(screen.getByRole("img", { name: "Passed" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Never run" })).toBeTruthy();
  });

  it("hides the passing badge while no case has been run", () => {
    cases = [mkCase("1", null), mkCase("2", null)];
    renderTab();
    // no last_result anywhere → no "0 / 2 passing" badge
    expect(screen.queryByText(/passing/)).toBeNull();
  });

  it("AC-35: Run eval is disabled with a reason when there are no cases", () => {
    renderTab();
    const btn = screen.getByRole("button", { name: "Run eval" }) as HTMLButtonElement;
    // disabled + tooltip on the wrapper
    expect(btn.disabled).toBe(true);
    expect(btn.parentElement!.title).toBe("Add at least one eval case to run an eval.");
  });

  it("AC-35: Run eval is disabled while a run is active, and starts a run otherwise", () => {
    cases = [mkCase("1", null)];
    runs = [mkRun("1", { status: "running", cases_completed: 1 })];
    renderTab();
    // active run blocks start and shows progress
    expect((screen.getByRole("button", { name: "Run eval" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    runs = [];
    renderTab();
    // idle + cases → click starts a run
    fireEvent.click(screen.getByRole("button", { name: "Run eval" }));
    expect(startMutate).toHaveBeenCalledTimes(1);
  });

  it("metrics: shows latest run values, deltas vs previous scored run, pass count, cost and link", () => {
    // newest first; the failed run is skipped when picking latest/previous
    runs = [
      mkRun("3", { status: "failed" }),
      mkRun("2", { recall: 0.8, precision: 0.9, citation_rate: 0.95, passed: 2, cost_usd: 0.25 }),
      mkRun("1", { recall: 0.6, precision: 0.95, citation_rate: 0.95 }),
    ];
    renderTab();
    // latest done run: recall 80 (+0.20 vs 60), precision dropped 0.05
    expect(screen.getByText("RECALL").parentElement!.parentElement!.textContent).toContain("0.20");
    expect(screen.getByText("PRECISION").parentElement!.parentElement!.textContent).toContain("0.05");
    expect(screen.getByText(/2\/3 passed/).textContent).toContain("$0.25");
    // links to the runs page
    expect(screen.getByRole("link", { name: "View runs →" }).getAttribute("href")).toBe("/eval/ag1");
  });

  it("metrics: shows an empty state when there is no scored run", () => {
    runs = [mkRun("1", { status: "running" })];
    renderTab();
    // no tiles, only the empty hint
    expect(screen.getByText(/No eval runs yet/)).toBeTruthy();
    expect(screen.queryByText("RECALL")).toBeNull();
  });
});
