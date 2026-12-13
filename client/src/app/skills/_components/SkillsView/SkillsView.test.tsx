import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillDetail } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { ToastProvider } from "../../../../lib/toast";

const skill = (over: Partial<SkillDetail>): SkillDetail => ({
  id: "s1",
  name: "branch-coverage-check",
  description: "When a diff adds a conditional, flag untested branches.",
  type: "rubric",
  source: "manual",
  body: "# Branch coverage\n\nCheck **every** branch.",
  enabled: true,
  version: 2,
  agent_count: 1,
  created_at: "",
  updated_at: "",
  ...over,
});
const SKILLS = [
  skill({}),
  skill({ id: "s2", name: "api-versioning-policy", type: "convention", source: "imported_file", agent_count: 0 }),
];
const updateMutate = vi.fn();
const refetch = vi.fn();
type SkillsQuery = { data: SkillDetail[] | undefined; isLoading: boolean; isError: boolean };
const READY: SkillsQuery = { data: SKILLS, isLoading: false, isError: false };
let skillsQuery: SkillsQuery = READY;

vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
// The Project Context section has its own tests (components/context-docs).
vi.mock("../../../../components/context-docs", () => ({ ContextDocsPicker: () => null }));

vi.mock("../../../../lib/hooks/skills", () => ({
  useSkills: () => ({ ...skillsQuery, refetch }),
  useUpdateSkill: () => ({ mutate: updateMutate, isPending: false }),
  useCreateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useImportSkillPreview: () => ({ mutate: vi.fn(), isPending: false, reset: vi.fn() }),
}));

import { SkillsView } from "./SkillsView";

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <ToastProvider>
        <SkillsView />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  updateMutate.mockClear();
  refetch.mockClear();
  skillsQuery = READY;
});
afterEach(cleanup);

describe("SkillsView", () => {
  it("renders a card per skill with type, agents and enabled toggle", () => {
    renderView();
    expect(screen.getByText("branch-coverage-check")).toBeInTheDocument();
    expect(screen.getByText("api-versioning-policy")).toBeInTheDocument();
    expect(screen.getByText("1 agent")).toBeInTheDocument();
    expect(screen.getByText("not attached")).toBeInTheDocument();
    expect(screen.getAllByRole("switch")).toHaveLength(2);
  });

  it("toggling a card disables the skill globally without opening it", () => {
    renderView();
    fireEvent.click(screen.getAllByRole("switch")[0]!);
    expect(updateMutate).toHaveBeenCalledWith({ id: "s1", patch: { enabled: false } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("filters by search", () => {
    renderView();
    fireEvent.change(screen.getByLabelText("Search skills…"), { target: { value: "versioning" } });
    expect(screen.queryByText("branch-coverage-check")).not.toBeInTheDocument();
    expect(screen.getByText("api-versioning-policy")).toBeInTheDocument();
  });

  it("clicking a card opens the preview drawer with the rendered body; Edit shows the form", () => {
    renderView();
    fireEvent.click(screen.getByText("branch-coverage-check"));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("v2")).toBeInTheDocument();
    expect(within(dialog).getByText("every").tagName).toBe("STRONG");
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }));
    expect(within(dialog).getByLabelText("Name")).toHaveValue("branch-coverage-check");
    expect(within(dialog).getByText(/Write it as a directive/)).toBeInTheDocument();
  });

  it("an imported skill's preview carries the trust notice", () => {
    renderView();
    fireEvent.click(screen.getByText("api-versioning-policy"));
    expect(screen.getByText(/someone else's instructions/)).toBeInTheDocument();
  });

  it("while loading shows skeletons and no cards, empty state or error", () => {
    skillsQuery = { data: undefined, isLoading: true, isError: false };
    const { container } = renderView();
    expect(container.querySelectorAll(".skeleton")).toHaveLength(3);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByText("No skills yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("on a load error shows the error state and Retry refetches", () => {
    skillsQuery = { data: undefined, isLoading: false, isError: true };
    renderView();
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Could not load skills.")).toBeInTheDocument();
    expect(screen.queryByText("No skills yet")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("with no skills shows the empty state whose CTA opens the create drawer", () => {
    skillsQuery = { data: [], isLoading: false, isError: false };
    renderView();
    expect(screen.getByText("No skills yet")).toBeInTheDocument();
    expect(screen.queryByText(/No skills match/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create a skill" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("a search with no match shows the no-match message, not the empty state", () => {
    renderView();
    fireEvent.change(screen.getByLabelText("Search skills…"), { target: { value: "zzz-nothing" } });
    expect(screen.getByText("No skills match “zzz-nothing”.")).toBeInTheDocument();
    expect(screen.queryByText("No skills yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});
