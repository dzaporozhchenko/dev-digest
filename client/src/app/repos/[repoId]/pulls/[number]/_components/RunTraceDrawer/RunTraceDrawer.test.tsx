import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/runs.json"; // apps/web/messages/en/runs.json

// Mock the trace hooks so the drawer renders without a query client / SSE.
let TRACE: RunTrace;
const BASE_TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, cost_usd: 0.06, findings: 2, grounding: "2/2 passed" },
  prompt_assembly: {
    system: "You are a reviewer.",
    skills: "### Skill: a\n\n### Skill: b",
    skills_meta: [
      { name: "branch-coverage-check", tokens: 1000 },
      { name: "corner-case-hunter", tokens: 240 },
    ],
    memory: null,
    specs: null,
    user: "Review PR #482",
  },
  tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
  raw_output: '{"verdict":"request_changes"}',
  memory_pulled: [{ pr: 471, text: "rate-limit public endpoints" }],
  specs_read: [],
  log: [
    { t: "00.10", kind: "info", msg: "Starting review with agent Security" },
    { t: "00.90", kind: "result", msg: "Citation grounding: 2/2 passed" },
  ],
};

TRACE = BASE_TRACE;
vi.mock("../../../../../../../lib/hooks/trace", () => ({
  useRunTrace: () => ({ data: TRACE, isLoading: false }),
}));
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useRunEvents: () => ({ events: [], running: false }),
}));

import RunTraceDrawer from "./RunTraceDrawer";

afterEach(() => {
  cleanup();
  TRACE = BASE_TRACE;
});

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <div data-theme="dark">{ui}</div>
    </NextIntlClientProvider>,
  );
}

describe("A5 Run Trace drawer (smoke)", () => {
  it("renders the trace tabs and stats", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByText("Tool calls")).toBeInTheDocument();
  });

  it("shows the run's USD cost as a stat tile", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("COST")).toBeInTheDocument();
    // sub-dollar costs carry three decimals (see formatCost)
    expect(screen.getByText("$0.060")).toBeInTheDocument();
  });

  it("shows the skills block with its skill count and added tokens in prompt assembly", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.getByText("Skills (dynamic)")).toBeInTheDocument();
    const meta = screen.getByText("2 skills · +1,240 tokens");
    expect(meta).toHaveAttribute("title", "branch-coverage-check: 1,000\ncorner-case-hunter: 240");
  });

  it("switches to the live log tab", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("log"));
    // LiveLogStream renders its filter input
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
  });

  describe("project context specs", () => {
    const withSpecs = (): RunTrace => ({
      ...BASE_TRACE,
      specs_read: ["specs/a.md", "docs/b.md", "old.md"],
      prompt_assembly: {
        ...BASE_TRACE.prompt_assembly,
        specs: "## Project context\n...",
        specs_meta: [
          { path: "specs/a.md", type: "specs", tokens: 1200, via: "agent" },
          { path: "docs/b.md", type: "docs", tokens: 300, via: "skill:conv", truncated: true },
        ],
      },
    });

    it("shows per-doc tokens (and truncated) next to Specs read; paths without meta have none", () => {
      TRACE = withSpecs();
      renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
      expect(screen.getByText("1,200 tok")).toBeInTheDocument();
      expect(screen.getByText("300 tok · truncated")).toBeInTheDocument();
      expect(screen.getAllByText(/ tok/)).toHaveLength(2);
      expect(screen.getByText("old.md")).toBeInTheDocument();
    });

    it("shows the untrusted project-context block with doc count and total tokens", () => {
      TRACE = withSpecs();
      renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
      fireEvent.click(screen.getByText("Prompt assembly"));
      expect(screen.getByText("Project context — attached specs (untrusted)")).toBeInTheDocument();
      expect(screen.getByText("2 docs · +1,500 tokens")).toHaveAttribute(
        "title",
        "specs/a.md: 1,200 (agent)\ndocs/b.md: 300 (skill:conv, truncated)",
      );
    });

    it("older traces without specs_meta render the specs without attribution", () => {
      TRACE = {
        ...BASE_TRACE,
        specs_read: ["specs/a.md"],
        prompt_assembly: { ...BASE_TRACE.prompt_assembly, specs: "legacy" },
      };
      renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
      expect(screen.getByText("specs/a.md")).toBeInTheDocument();
      expect(screen.queryByText(/ tok$/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByText("Prompt assembly"));
      expect(screen.getByText("Project context — attached specs (untrusted)")).toBeInTheDocument();
      expect(screen.queryByText(/docs? · \+/)).not.toBeInTheDocument();
    });
  });
});
