import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingReason, OnboardingTour, OnboardingTourState } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/onboarding.json";
import { ToastProvider } from "@/lib/toast";

const REPO = { id: "repo-1", name: "payments-api", full_name: "acme/payments-api", default_branch: "main" };

let q: { data?: OnboardingTourState; isLoading: boolean; isError: boolean; error: Error | null; timedOut: boolean };
const generate = vi.fn();
const resync = vi.fn();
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
  useOnboardingTour: () => ({ ...q, refetch }),
  useGenerateOnboardingTour: () => ({ mutate: generate, isPending: false }),
  useResyncRepoIntel: () => ({ mutate: resync, isPending: false }),
}));

import { OnboardingTourView } from "./OnboardingTourView";

const base = {
  placeholder: null,
  origin: "facts" as const,
};
const tour = (reasons: OnboardingReason[] = []): OnboardingTour => ({
  schema_version: 1,
  repo_id: "repo-1",
  status: "complete",
  reasons,
  generated_at: new Date(Date.now() - 3600_000).toISOString(),
  built_from: { commit_sha: "abc", indexer_version: 1, index_status: "full", files_indexed: 120, has_clone: true },
  usage: null,
  facts_summary: { stack: [], structure: [], routes_total: 0, routes_listed: 0, scripts_total: 0, key_files: [], truncated: false },
  sections: [
    { kind: "architecture_overview", title: "A", ...base, body_md: "Hello arch", diagram: null },
    { kind: "critical_paths", title: "C", ...base, files: [{ path: "src/a.ts", description: "core", description_source: "facts" }] },
    { kind: "how_to_run", title: "H", ...base, intro_md: null, steps: [{ command: "pnpm dev", note: null, source_file: null }] },
    { kind: "guided_reading", title: "G", ...base, basis: "key_files", items: [{ path: "src/b.ts", why: "entry", why_source: "facts", score: null }] },
    { kind: "first_tasks", title: "F", ...base, tasks: [{ title: "Add test", scope: null, complexity: "low" }] },
  ],
});
const state = (over: Partial<OnboardingTourState>): OnboardingTourState => ({
  state: "none",
  job: null,
  tour: null,
  stale: false,
  last_attempt: null,
  ...over,
});

const renderView = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: messages }} timeZone="UTC">
      <ToastProvider>
        <OnboardingTourView />
      </ToastProvider>
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  q = { data: undefined, isLoading: false, isError: false, error: null, timedOut: false };
  generate.mockClear();
  resync.mockClear();
});
afterEach(cleanup);

describe("OnboardingTourView", () => {
  it("none: empty state with estimate; CTA generates", () => {
    q.data = state({});
    renderView();
    expect(screen.getByText(/Takes 30–60s and ~5,000 tokens/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Generate onboarding tour" }));
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("failed first attempt: banner + Retry above the empty state", () => {
    q.data = state({ last_attempt: { at: "x", outcome: "failed", reason: "llm_failed", message: "boom" } });
    renderView();
    expect(screen.getByRole("alert")).toHaveTextContent("Generation failed — no tour yet");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Generate onboarding tour" })).toBeInTheDocument();
  });

  it("generating with no tour: polite status indicator", () => {
    q.data = state({ state: "generating", job: { id: "j", status: "running", started_at: null } });
    renderView();
    expect(screen.getByText("Generating onboarding tour…").closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
  });

  it("timed out: longer-than-expected + Retry", () => {
    q.data = state({ state: "generating", job: { id: "j", status: "running", started_at: null } });
    q.timedOut = true;
    renderView();
    expect(screen.getByText("Taking longer than expected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("ready: header, five sections in order, TOC", () => {
    q.data = state({ state: "ready", tour: tour() });
    const { container } = renderView();
    expect(screen.getByText("Onboarding for payments-api")).toBeInTheDocument();
    const ids = Array.from(container.querySelectorAll("section[id]")).map((e) => e.id);
    expect(ids).toEqual(["architecture_overview", "critical_paths", "how_to_run", "guided_reading", "first_tasks"]);
    expect(screen.getByRole("navigation", { name: "On this page" })).toBeInTheDocument();
  });

  it("regenerating over a tour: keeps tour, Regenerate disabled, last-attempt notice stays", () => {
    q.data = state({
      state: "generating",
      tour: tour(),
      job: { id: "j", status: "running", started_at: null },
      last_attempt: { at: "x", outcome: "failed", reason: "llm_failed", message: null },
    });
    const { container } = renderView();
    expect(container.querySelector("section#critical_paths")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Regenerating…/ })).toBeDisabled();
    expect(screen.getByText(/Regenerate failed — showing tour from/)).toBeInTheDocument();
  });

  it("error: inline ErrorState keeps the already-shown tour", () => {
    q.data = state({ state: "ready", tour: tour() });
    q.isError = true;
    q.error = new Error("net");
    const { container } = renderView();
    expect(screen.getByText("Couldn’t load the onboarding tour")).toBeInTheDocument();
    expect(container.querySelector("section#how_to_run")).toBeTruthy();
    expect(screen.getByText("Onboarding for payments-api")).toBeInTheDocument();
  });

  it("stale: hint with Regenerate", () => {
    q.data = state({ state: "ready", tour: tour(), stale: true });
    renderView();
    expect(screen.getByText(/Stale — index changed/)).toBeInTheDocument();
  });

  it("index_partial: badge + Resync", () => {
    q.data = state({ state: "ready", tour: tour(["index_partial"]) });
    renderView();
    expect(screen.getByText("Index partial — tour may miss files")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Re-index/ }));
    expect(resync).toHaveBeenCalledTimes(1);
  });
});
