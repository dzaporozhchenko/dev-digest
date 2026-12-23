import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalOverview, EvalRunSummary } from "@devdigest/shared";
import { NAV } from "@devdigest/ui";
import messages from "../../../../../messages/en/evalDashboard.json";
import { activeKeyFor } from "../../../../components/app-shell/helpers";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
// AppShell pulls in repos/settings hooks; the dashboard only needs its children.
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

let overview: { data?: EvalOverview; isLoading: boolean; isError: boolean } = { isLoading: false, isError: false };
vi.mock("../../../../lib/hooks/eval", () => ({
  useEvalOverview: () => ({ ...overview, refetch: vi.fn() }),
}));

import { EvalDashboard } from "./EvalDashboard";

afterEach(() => {
  cleanup();
  push.mockClear();
});

const run = (over: Partial<EvalRunSummary>): EvalRunSummary => ({
  id: "r1",
  agent_id: "a1",
  agent_name: "Security Reviewer",
  status: "done",
  error: null,
  started_at: "2026-05-29T09:14:00",
  finished_at: null,
  agent_version: 7,
  provider: "openai",
  model: "gpt-4.1",
  dataset_version: "d1",
  cases_total: 20,
  cases_completed: 20,
  cases_errored: 0,
  recall: 0.82,
  precision: 0.91,
  citation_rate: 0.95,
  invalid_citations: 0,
  unlabeled_findings: 0,
  passed: 17,
  cost_usd: null,
  ...over,
});

function renderView(data: EvalOverview) {
  overview = { data, isLoading: false, isError: false };
  render(
    <NextIntlClientProvider locale="en" messages={{ evalDashboard: messages }}>
      <EvalDashboard />
    </NextIntlClientProvider>,
  );
}

describe("EvalDashboard", () => {
  it("shows an agent card with latest metrics linking to the agent's eval page", () => {
    renderView({
      agents: [{ agent_id: "a1", name: "Security Reviewer", model: "gpt-4.1", case_count: 20, latest_run: run({}) }],
      recent_runs: [],
    });
    // The whole card is a link to /eval/<agentId>.
    const card = screen.getByRole("link", { name: /Security Reviewer/ });
    expect(card).toHaveAttribute("href", "/eval/a1");
    expect(within(card).getByText("gpt-4.1")).toBeInTheDocument();
    expect(within(card).getByText(/Last run v7 · .* · 17\/20 pass/)).toBeInTheDocument();
    // Metrics come from the latest run, rounded to whole percents.
    expect(within(card).getByText("82%")).toBeInTheDocument();
    expect(within(card).getByText("91%")).toBeInTheDocument();
    expect(within(card).getByText("95%")).toBeInTheDocument();
  });

  it("renders a dash for metrics of an agent that has cases but no finished run", () => {
    renderView({
      agents: [{ agent_id: "a2", name: "Mentor", model: "m", case_count: 3, latest_run: null }],
      recent_runs: [],
    });
    const card = screen.getByRole("link", { name: /Mentor/ });
    expect(within(card).getAllByText("—")).toHaveLength(3);
    expect(within(card).getByText(/3 cases/)).toBeInTheDocument();
  });

  it("lists recent runs across agents with pass counts and a status badge each", () => {
    renderView({
      agents: [{ agent_id: "a1", name: "Security Reviewer", model: "m", case_count: 1, latest_run: null }],
      recent_runs: [
        run({ id: "r1", status: "running", recall: null, passed: 0 }),
        run({ id: "r2", agent_name: "Performance Reviewer", status: "failed", passed: 13, cases_total: 18 }),
      ],
    });
    // Run rows carry the agent name, pass N/M and the status label.
    expect(screen.getByText("Performance Reviewer")).toBeInTheDocument();
    expect(screen.getByText("13/18")).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });

  it("shows the empty state with a link to Agents when there are no cases", () => {
    renderView({ agents: [], recent_runs: [] });
    // Empty state explains how to create a case and offers navigation to Agents.
    expect(screen.getByText(/Turn into eval case/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to Agents" }));
    expect(push).toHaveBeenCalledWith("/agents");
  });
});

describe("Eval Dashboard nav (AC-40)", () => {
  it("has a sidebar item for /eval that is active on that route", () => {
    // The sidebar links to /eval and highlights it there.
    const items = NAV.flatMap((g: { items: { key: string; href?: string }[] }) => g.items);
    expect(items.find((i) => i.key === "eval")?.href).toBe("/eval");
    expect(activeKeyFor("/eval")).toBe("eval");
    expect(activeKeyFor("/eval/a1")).toBe("eval");
  });
});
