import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, AgentSkill, SkillDetail } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import skillsMessages from "../../../../../../../../messages/en/skills.json";
import { ToastProvider } from "../../../../../../../lib/toast";
import { moveItem, toggleAttach } from "./helpers";

const mutate = vi.fn();
const skill = (id: string, name: string, enabled = true): SkillDetail => ({
  id,
  name,
  description: `${name} description`,
  type: "rubric",
  source: "manual",
  body: "# b",
  enabled,
  version: 1,
  agent_count: 0,
  created_at: "",
  updated_at: "",
});
const SKILLS = [skill("s1", "alpha"), skill("s2", "beta"), skill("s3", "gamma", false)];
const link = (skill_id: string, name: string, order: number, enabled = true): AgentSkill => ({
  agent_id: "ag1",
  skill_id,
  order,
  enabled,
  name,
  description: "",
  type: "rubric",
  skill_enabled: true,
});
let LINKS: AgentSkill[] = [];
type QueryState = { isLoading: boolean; isError: boolean };
const OK: QueryState = { isLoading: false, isError: false };
let skillsState: QueryState & { data?: SkillDetail[] } = OK;
let linksState: QueryState = OK;
const refetchSkills = vi.fn();
const refetchLinks = vi.fn();

vi.mock("../../../../../../../lib/hooks/skills", () => ({
  useSkills: () => ({ data: SKILLS, ...skillsState, refetch: refetchSkills }),
  useAgentSkills: () => ({ data: LINKS, ...linksState, refetch: refetchLinks }),
  useSetAgentSkills: () => ({ mutate, isPending: false }),
}));

import { SkillsTab } from "./SkillsTab";

const AGENT = { id: "ag1", name: "A" } as Agent;

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: agentsMessages, skills: skillsMessages }}>
      <ToastProvider>
        <SkillsTab agent={AGENT} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mutate.mockReset();
  refetchSkills.mockReset();
  refetchLinks.mockReset();
  skillsState = OK;
  linksState = OK;
  LINKS = [link("s2", "beta", 0), link("s1", "alpha", 1, false)];
});
afterEach(cleanup);

describe("SkillsTab helpers", () => {
  it("moveItem clamps and reorders", () => {
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 0, 9)).toEqual(["b", "a"]);
  });
  it("toggleAttach appends enabled or removes", () => {
    expect(toggleAttach([], "x")).toEqual([{ skill_id: "x", enabled: true }]);
    expect(toggleAttach([{ skill_id: "x", enabled: false }], "x")).toEqual([]);
  });
});

describe("SkillsTab", () => {
  it("lists attached skills in saved order, the rest as available, and counts active ones", () => {
    renderTab();
    const attached = within(screen.getByTestId("attached-skills")).getAllByRole("listitem");
    expect(attached.map((li) => within(li).getByText(/^(alpha|beta)$/).textContent)).toEqual(["beta", "alpha"]);
    expect(within(screen.getByTestId("available-skills")).getByText("gamma")).toBeInTheDocument();
    // beta is on; alpha is off for this agent → 1 of 3
    expect(screen.getByText("1 of 3 enabled")).toBeInTheDocument();
    expect(screen.getByText("disabled on the Skills page — not sent")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save skills" })).toBeDisabled();
  });

  it("reorder + toggle + attach produce the saved ordered payload", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Move “alpha” up" }));
    fireEvent.click(within(screen.getByLabelText("Use “alpha” in this agent's reviews")).getByRole("switch"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “gamma”" }));
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save skills" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]![0]).toEqual({
      agentId: "ag1",
      skills: [
        { skill_id: "s1", enabled: true },
        { skill_id: "s2", enabled: true },
        { skill_id: "s3", enabled: true },
      ],
    });
  });

  it("the filter narrows both lists, case-insensitively, by name or description", () => {
    renderTab();
    const filter = screen.getByLabelText("Filter skills…");
    fireEvent.change(filter, { target: { value: "ALPHA" } });
    const attached = within(screen.getByTestId("attached-skills"));
    expect(attached.getByText("alpha")).toBeInTheDocument();
    expect(attached.queryByText("beta")).not.toBeInTheDocument();
    expect(screen.queryByTestId("available-skills")).not.toBeInTheDocument(); // gamma filtered out → section hidden

    fireEvent.change(filter, { target: { value: "gamma desc" } });
    expect(within(screen.getByTestId("available-skills")).getByText("gamma")).toBeInTheDocument();
    expect(within(screen.getByTestId("attached-skills")).queryAllByRole("listitem")).toHaveLength(0);

    // whitespace-only query shows everything again
    fireEvent.change(filter, { target: { value: "   " } });
    expect(within(screen.getByTestId("attached-skills")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("with skills in the workspace but none attached, says so and offers all as available", () => {
    LINKS = [];
    renderTab();
    expect(
      screen.getByText("No skills attached — this agent reviews with its system prompt only."),
    ).toBeInTheDocument();
    expect(within(screen.getByTestId("attached-skills")).queryAllByRole("listitem")).toHaveLength(0);
    const available = within(screen.getByTestId("available-skills"));
    for (const name of ["alpha", "beta", "gamma"]) expect(available.getByText(name)).toBeInTheDocument();
    expect(screen.getByText("0 of 3 enabled")).toBeInTheDocument();
  });

  it("detaching a skill moves it back to available", () => {
    renderTab();
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “beta”" }));
    expect(within(screen.getByTestId("available-skills")).getByText("beta")).toBeInTheDocument();
  });
});

describe("SkillsTab — loading / error / empty", () => {
  it.each([
    ["skills", () => (skillsState = { ...OK, isLoading: true })],
    ["agent links", () => (linksState = { ...OK, isLoading: true })],
  ])("shows skeletons while %s are loading", (_label, arrange) => {
    arrange();
    const { container } = renderTab();
    expect(container.querySelectorAll(".skeleton")).toHaveLength(2);
    expect(screen.queryByTestId("attached-skills")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["skills", () => (skillsState = { ...OK, isError: true })],
    ["agent links", () => (linksState = { ...OK, isError: true })],
  ])("shows the error state when %s fail, and Retry refetches both", (_label, arrange) => {
    arrange();
    renderTab();
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Could not load skills.")).toBeInTheDocument();
    expect(screen.queryByTestId("attached-skills")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(refetchSkills).toHaveBeenCalledTimes(1);
    expect(refetchLinks).toHaveBeenCalledTimes(1);
  });

  it("with no skills in the workspace shows the empty state linking to /skills", () => {
    skillsState = { ...OK, data: [] };
    LINKS = [];
    renderTab();
    expect(screen.getByText("No skills in this workspace yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open Skills/ })).toHaveAttribute("href", "/skills");
    expect(screen.queryByTestId("attached-skills")).not.toBeInTheDocument();
  });
});
