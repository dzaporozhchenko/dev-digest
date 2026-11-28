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

vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../../../../lib/hooks/skills", () => ({
  useSkills: () => ({ data: SKILLS, isLoading: false, isError: false }),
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

beforeEach(() => updateMutate.mockClear());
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
});
