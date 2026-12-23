import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/evalsTab.json";

const startMutate = vi.fn();
let cases: unknown[] = [];
let runs: unknown[] = [];
const details: Record<string, unknown> = {};

vi.mock("@/lib/hooks/eval", () => ({
  useEvalCases: () => ({ data: cases, isLoading: false, isError: false }),
  useEvalRuns: () => ({ data: runs }),
  useStartEvalRun: () => ({ mutate: startMutate, isPending: false }),
  useDeleteEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useEvalRun: (id: string) => ({ data: details[id], isError: false }),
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
const detail = (id: string, prompt: string, over: Record<string, unknown> = {}) => ({
  ...mkRun(id, over),
  config: { provider: "openai", model: "m", system_prompt: prompt, strategy: "single", skills: [] },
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
    expect(screen.getByText("1/3 cases")).toBeTruthy();
    cleanup();
    runs = [];
    renderTab();
    // idle + cases → click starts a run
    fireEvent.click(screen.getByRole("button", { name: "Run eval" }));
    expect(startMutate).toHaveBeenCalledTimes(1);
  });

  it("AC-33: renders — for unavailable metrics", () => {
    runs = [mkRun("1")];
    renderTab();
    // citation_rate null → em dash
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
  });

  it("AC-36: Compare enabled only for exactly two terminal runs", () => {
    runs = [mkRun("1"), mkRun("2"), mkRun("3", { status: "failed" })];
    renderTab();
    const compare = screen.getByRole("button", { name: "Compare" }) as HTMLButtonElement;
    const pick = (n: number) => fireEvent.click(screen.getAllByRole("checkbox")[n]!);
    // 0 selected
    expect(compare.disabled).toBe(true);
    pick(0);
    // 1 selected
    expect(compare.disabled).toBe(true);
    pick(1);
    // 2 terminal selected, label shown
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(compare.disabled).toBe(false);
    pick(1);
    pick(2);
    // a failed run disables compare
    expect(compare.disabled).toBe(true);
  });

  it("AC-37/38/39: compare modal shows deltas, prompt diff, config changes and dataset warning", () => {
    runs = [mkRun("1"), mkRun("2")];
    details["1"] = detail("1", "line1\nold", { recall: 0.5, cost_usd: 0.1, dataset_version: "d1" });
    details["2"] = detail("2", "line1\nnew", { recall: 0.7, cost_usd: 0.2, dataset_version: "d2", model: "m2" });
    (details["2"] as { config: { model: string } }).config.model = "m2";
    renderTab();
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    fireEvent.click(screen.getAllByRole("checkbox")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    const dlg = within(screen.getByRole("dialog"));
    // title old → new
    expect(dlg.getByText("Compare runs · v1 → v2")).toBeTruthy();
    // recall improved by 20pt; cost up $0.10
    expect(dlg.getByText("+20pt")).toBeTruthy();
    expect(dlg.getByText("+$0.10")).toBeTruthy();
    // unavailable citation → no delta text beyond the three present
    expect(dlg.getAllByText(/pt$/)).toHaveLength(2);
    // removed/added lines
    expect(dlg.getByText("- old").closest("[data-diff]")!.getAttribute("data-diff")).toBe("del");
    expect(dlg.getByText("+ new").closest("[data-diff]")!.getAttribute("data-diff")).toBe("add");
    // model change listed
    expect(dlg.getByText("model: m → m2")).toBeTruthy();
    // different datasets warn
    expect(dlg.getByRole("alert").textContent).toContain("d1 vs d2");
  });

  it("AC-38: shows 'System prompt unchanged' for equal prompts", () => {
    runs = [mkRun("1"), mkRun("2")];
    details["1"] = detail("1", "same");
    details["2"] = detail("2", "same");
    renderTab();
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    fireEvent.click(screen.getAllByRole("checkbox")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    // equal prompt → unchanged note, no alert (same dataset)
    expect(screen.getByText("System prompt unchanged")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
