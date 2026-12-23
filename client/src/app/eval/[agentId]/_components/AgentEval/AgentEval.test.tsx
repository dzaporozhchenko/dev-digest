import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../messages/en/evalAgent.json";

const startMutate = vi.fn();
let cases: unknown[] = [];
let runs: unknown[] = [];
const details: Record<string, unknown> = {};

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/agents", () => ({
  useAgent: () => ({ data: { id: "ag1", name: "Sec", model: "gpt-x" }, isLoading: false, isError: false }),
}));
vi.mock("@/lib/hooks/eval", () => ({
  useEvalCases: () => ({ data: cases }),
  useEvalRuns: () => ({ data: runs }),
  useStartEvalRun: () => ({ mutate: startMutate, isPending: false }),
  useEvalRun: (id: string) => ({ data: details[id], isError: false }),
}));
// Recharts needs layout; the chart itself is covered by the visual check.
vi.mock("@devdigest/ui", async (orig) => ({
  ...(await orig<typeof import("@devdigest/ui")>()),
  LineChart: () => <div data-testid="trend" />,
}));

import { AgentEval } from "./AgentEval";

const mkRun = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  status: "done",
  started_at: `2026-01-0${id}T10:00:00Z`,
  agent_version: Number(id),
  model: "m",
  dataset_version: "d1",
  cases_total: 3,
  cases_completed: 3,
  recall: 0.8,
  precision: 0.9,
  citation_rate: 0.95,
  invalid_citations: 0,
  passed: 2,
  cost_usd: 0.1,
  ...over,
});
const detail = (id: string, prompt: string, over: Record<string, unknown> = {}) => ({
  ...mkRun(id, over),
  config: { provider: "openai", model: "m", system_prompt: prompt, strategy: "single", skills: [] },
});

function renderPage() {
  render(
    <NextIntlClientProvider locale="en" messages={{ evalAgent: messages }}>
      <AgentEval agentId="ag1" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  startMutate.mockReset();
  cases = [{ id: "c1" }, { id: "c2" }, { id: "c3" }];
  runs = [];
});
afterEach(cleanup);

describe("AgentEval", () => {
  it("renders header, metric cards, trend and runs table", () => {
    runs = [mkRun("2", { recall: 0.9 }), mkRun("1")];
    renderPage();
    // title, model badge and subtitle with run/case counts
    expect(screen.getByRole("heading", { name: "Sec" })).toBeTruthy();
    expect(screen.getByText("gpt-x")).toBeTruthy();
    expect(screen.getByText("Regression harness · 2 runs on the 3-case set")).toBeTruthy();
    // back link to the dashboard
    expect(screen.getByRole("link", { name: /All agents/ }).getAttribute("href")).toBe("/eval");
    // three metric cards + trend chart + one checkbox per run
    expect(screen.getByText("CITATION ACCURACY")).toBeTruthy();
    expect(screen.getByTestId("trend")).toBeTruthy();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  });

  it("shows the alert only when precision or recall dropped vs the previous run", () => {
    runs = [mkRun("2", { precision: 0.7 }), mkRun("1", { precision: 0.9 })];
    renderPage();
    // 20pt precision drop on v2
    expect(screen.getByRole("alert").textContent).toContain("Precision dipped 20pts on v2");
    cleanup();
    runs = [mkRun("2", { recall: 0.9 }), mkRun("1")];
    renderPage();
    // improvement → no alert
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Run eval is disabled without cases and starts a run otherwise", () => {
    cases = [];
    renderPage();
    // no cases → disabled
    expect((screen.getByRole("button", { name: "Run eval" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    cases = [{ id: "c1" }];
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Run eval" }));
    // idle + cases → mutation fired
    expect(startMutate).toHaveBeenCalledTimes(1);
  });

  it("Compare enabled only for exactly two terminal runs and opens the modal", () => {
    runs = [mkRun("1"), mkRun("2"), mkRun("3", { status: "failed" })];
    details["1"] = detail("1", "line1\nold", { recall: 0.5, cost_usd: 0.1, dataset_version: "d1" });
    details["2"] = detail("2", "line1\nnew", { recall: 0.7, cost_usd: 0.2, dataset_version: "d2" });
    renderPage();
    const compare = screen.getByRole("button", { name: "Compare" }) as HTMLButtonElement;
    const pick = (n: number) => fireEvent.click(screen.getAllByRole("checkbox")[n]!);
    // one selected → disabled
    pick(0);
    expect(compare.disabled).toBe(true);
    pick(1);
    // two terminal runs selected
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(compare.disabled).toBe(false);
    fireEvent.click(compare);
    const dlg = within(screen.getByRole("dialog"));
    // deltas, prompt diff and dataset warning
    expect(dlg.getByText("Compare runs · v1 → v2")).toBeTruthy();
    expect(dlg.getByText("+20pt")).toBeTruthy();
    expect(dlg.getByText("+ new").closest("[data-diff]")!.getAttribute("data-diff")).toBe("add");
    expect(dlg.getByRole("alert").textContent).toContain("d1 vs d2");
  });

  it("a selected run can be unselected, even if the click is delivered twice", () => {
    runs = [mkRun("1"), mkRun("2")];
    renderPage();
    const box = () => screen.getAllByRole("checkbox")[0]!;
    fireEvent.click(box());
    // selected
    expect(box().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(box());
    // unselected again
    expect(box().getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText(/selected/)).toBeNull();
    // Firefox/Safari can re-dispatch the click via the wrapping <label>; two clicks in one
    // batch must still land on "checked", not cancel out
    act(() => {
      box().click();
      box().click();
    });
    expect(box().getAttribute("aria-checked")).toBe("true");
  });
});
