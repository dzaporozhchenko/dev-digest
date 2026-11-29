import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Convention, ConventionList, Repo } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";
import skillsMessages from "../../../../../../../messages/en/skills.json";
import { ToastProvider } from "@/lib/toast";

const REPO: Repo = {
  id: "repo-1",
  workspace_id: "ws",
  owner: "acme",
  name: "payments-api",
  full_name: "acme/payments-api",
  default_branch: "main",
  clone_path: "/clones/acme/payments-api",
  last_polled_at: null,
  created_by: null,
};

const conv = (over: Partial<Convention>): Convention => ({
  id: "c1",
  rule: "Use async/await instead of .then() chains",
  evidence_path: "src/api/users.ts",
  evidence_snippet: "const user = await db.users.find(id);",
  confidence: 0.91,
  accepted: false,
  status: "pending",
  evidence_line_start: 23,
  evidence_line_end: 31,
  created_at: "2026-11-28T10:00:00.000Z",
  ...over,
});

const RUN_DONE: ConventionList["last_run"] = {
  job_id: "j1",
  status: "done",
  error: null,
  scheduled_at: "2026-11-28T10:00:00.000Z",
  finished_at: "2026-11-28T10:00:30.000Z",
  samples: 14,
  proposed: 5,
  kept: 2,
};

let listState: { data?: ConventionList; isLoading: boolean; isError: boolean; error: Error | null };
const extractMutate = vi.fn();
const updateMutate = vi.fn();
const refetch = vi.fn();

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "repo-1" }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: REPO }),
  useRepoNotFound: () => false,
}));
vi.mock("@/lib/hooks", () => ({
  isRunInFlight: (l?: ConventionList) => l?.last_run?.status === "queued" || l?.last_run?.status === "running",
  useConventions: () => ({ ...listState, refetch }),
  useExtractConventions: () => ({ mutate: extractMutate, isPending: false }),
  useUpdateConvention: () => ({ mutate: updateMutate, isPending: false }),
  useCreateConventionSkill: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  useSkills: () => ({ data: [] }),
}));

import { ConventionsView } from "./ConventionsView";

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages, skills: skillsMessages }} timeZone="UTC">
      <ToastProvider>
        <ConventionsView />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  listState = { data: undefined, isLoading: false, isError: false, error: null };
  extractMutate.mockClear();
  updateMutate.mockClear();
});
afterEach(cleanup);

describe("ConventionsView", () => {
  it("shows the empty state until extraction has ever run, and its CTA starts a run", () => {
    listState.data = { candidates: [], last_run: null };
    renderView();
    expect(screen.getByText("No conventions extracted yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Re-scan/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run extraction" }));
    expect(extractMutate).toHaveBeenCalledTimes(1);
  });

  it("shows a scanning state while a run is in flight", () => {
    listState.data = { candidates: [], last_run: { ...RUN_DONE!, status: "running", finished_at: null } };
    renderView();
    expect(screen.getByText(/Sampling files and asking the model/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Scanning…/ })).toBeDisabled();
  });

  it("explains a failed run", () => {
    listState.data = {
      candidates: [],
      last_run: { ...RUN_DONE!, status: "failed", error: "OPENAI_API_KEY is not configured" },
    };
    renderView();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Extraction failed");
    expect(alert).toHaveTextContent("OPENAI_API_KEY is not configured");
  });

  it("shows a load error with retry", () => {
    listState = { data: undefined, isLoading: false, isError: true, error: new Error("boom") };
    renderView();
    expect(screen.getByText("Could not load conventions.")).toBeInTheDocument();
  });

  it("lists candidates grouped by state with evidence linked to GitHub", () => {
    listState.data = {
      candidates: [
        conv({}),
        conv({ id: "c2", rule: "Redis goes through the singleton", status: "accepted", accepted: true, evidence_path: "src/lib/redis.ts", evidence_line_start: 1, evidence_line_end: 1 }),
        conv({ id: "c3", rule: "Rejected rule", status: "rejected" }),
      ],
      last_run: RUN_DONE,
    };
    renderView();
    expect(screen.getByText(/3 candidates · grounded against sampled files/)).toBeInTheDocument();
    const pending = screen.getByRole("region", { name: "To review" });
    expect(within(pending).getByText("Use async/await instead of .then() chains")).toBeInTheDocument();
    const link = within(pending).getByRole("link", { name: "src/api/users.ts:23-31" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/main/src/api/users.ts#L23-L31");
    expect(within(screen.getByRole("region", { name: "Accepted" })).getByText("Redis goes through the singleton")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Rejected" })).getByText("Rejected rule")).toBeInTheDocument();
  });

  it("accepts, rejects and edits a candidate", () => {
    listState.data = { candidates: [conv({})], last_run: RUN_DONE };
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Accept as Skill" }));
    expect(updateMutate).toHaveBeenCalledWith({ id: "c1", patch: { status: "accepted" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(updateMutate).toHaveBeenCalledWith({ id: "c1", patch: { status: "rejected" } });

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Prefer async/await everywhere" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateMutate).toHaveBeenCalledWith({ id: "c1", patch: { rule: "Prefer async/await everywhere" } });
  });

  it("enables Create skill only once something is accepted, and opens the modal with accepted ones only", () => {
    listState.data = { candidates: [conv({})], last_run: RUN_DONE };
    const { unmount } = renderView();
    expect(screen.getByRole("button", { name: /Create skill/ })).toBeDisabled();
    unmount();

    listState.data = {
      candidates: [
        conv({ id: "c1", status: "accepted", accepted: true }),
        conv({ id: "c2", rule: "Pending rule" }),
        conv({ id: "c3", rule: "Rejected rule", status: "rejected" }),
      ],
      last_run: RUN_DONE,
    };
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Create skill (1 accepted)" }));
    const pick = screen.getByTestId("convention-skill-pick");
    expect(within(pick).getByText(/Use async\/await/)).toBeInTheDocument();
    expect(within(pick).queryByText("Pending rule")).not.toBeInTheDocument();
    expect(within(pick).queryByText("Rejected rule")).not.toBeInTheDocument();
  });
});
