/**
 * Spec-derived acceptance tests for the Onboarding Tour page
 * (specs/2026-12-13-onboarding-generator.md). Names carry the AC id.
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingReason, OnboardingTour, OnboardingTourState } from "@devdigest/shared";
import messages from "../../../../../messages/en/onboarding.json";
import { ToastProvider } from "@/lib/toast";
import { NAV } from "@/vendor/ui/nav";

const REPO = { id: "repo-1", name: "api", full_name: "acme/api", default_branch: "main" };
let q: { data?: OnboardingTourState; isLoading: boolean; isError: boolean; error: Error | null; timedOut: boolean };
const generate = vi.fn();
const resync = vi.fn();
const refetch = vi.fn();

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "repo-1" }) }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ activeRepo: REPO }), useRepoNotFound: () => false }));
vi.mock("@/lib/hooks", () => ({
  useOnboardingTour: () => ({ ...q, refetch }),
  useGenerateOnboardingTour: () => ({ mutate: generate, isPending: false }),
  useResyncRepoIntel: () => ({ mutate: resync, isPending: false }),
}));

import { OnboardingTourView } from "./_components/OnboardingTourView";
import { HowToRunSection } from "./_components/HowToRunSection";
import { CriticalPathsSection } from "./_components/CriticalPathsSection";

const base = { placeholder: null, origin: "facts" as const };
const tour = (over: Partial<OnboardingTour> = {}): OnboardingTour => ({
  schema_version: 1,
  repo_id: "repo-1",
  status: "complete",
  reasons: [],
  generated_at: "2026-11-28T10:00:00.000Z",
  built_from: { commit_sha: "abc", indexer_version: 1, index_status: "full", files_indexed: 5, has_clone: true },
  usage: null,
  facts_summary: { stack: [], structure: [], routes_total: 0, routes_listed: 0, scripts_total: 0, key_files: [], truncated: false },
  sections: [
    { kind: "architecture_overview", title: "A", ...base, body_md: "Hello", diagram: { nodes: [{ id: "src", label: "src", files: 2 }], edges: [], truncated: false } },
    { kind: "critical_paths", title: "C", ...base, files: [{ path: "src/a.ts", description: "imported by 3 files", description_source: "facts" }] },
    { kind: "how_to_run", title: "H", ...base, intro_md: null, steps: [{ command: "pnpm install", note: null, source_file: null }] },
    { kind: "guided_reading", title: "G", ...base, basis: "import_graph", items: [{ path: "src/a.ts", why: "Rank #1", why_source: "facts", score: 1 }] },
    { kind: "first_tasks", title: "F", ...base, tasks: [{ title: "Add test", scope: null, complexity: "low" }] },
  ],
  ...over,
});
const state = (over: Partial<OnboardingTourState>): OnboardingTourState => ({ state: "none", job: null, tour: null, stale: false, last_attempt: null, ...over });
const wrap = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={{ onboarding: messages }} timeZone="UTC">
    <ToastProvider>{ui}</ToastProvider>
  </NextIntlClientProvider>
);
const view = () => render(wrap(<OnboardingTourView />));

beforeEach(() => {
  q = { data: undefined, isLoading: false, isError: false, error: null, timedOut: false };
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AC-6 notice", () => {
  // Spec AC-6 observable: LLM fails on the regenerate -> last_attempt {skeleton_kept_previous, llm_failed};
  // "the UI shows the notice 'Regenerate failed — showing tour from <date>'". The implementation renders
  // "Regenerate produced a fallback — …" for outcome skeleton_kept_previous.
  it.fails("AC-6: skeleton_kept_previous + llm_failed shows 'Regenerate failed — showing tour from <date>' [DEFECT: wrong copy]", () => {
    q.data = state({
      state: "ready",
      tour: tour(),
      last_attempt: { at: "2026-12-01T00:00:00.000Z", outcome: "skeleton_kept_previous", reason: "llm_failed", message: null },
    });
    view();
    expect(screen.getByText(/Regenerate failed — showing tour from Nov 28, 2026/)).toBeInTheDocument();
  });
});

describe("AC-29 skeleton render", () => {
  it("AC-29: skeleton still shows ranked files, run steps and the diagram; First tasks names the reason", () => {
    const t = tour({
      status: "skeleton",
      reasons: ["llm_unconfigured"],
      sections: [
        { kind: "architecture_overview", title: "A", origin: "placeholder", placeholder: null, body_md: null, diagram: { nodes: [{ id: "src", label: "src", files: 2 }], edges: [], truncated: false } },
        { kind: "critical_paths", title: "C", ...base, files: [{ path: "src/a.ts", description: "imported by 3 files", description_source: "facts" }] },
        { kind: "how_to_run", title: "H", ...base, intro_md: null, steps: [{ command: "pnpm install", note: null, source_file: null }] },
        { kind: "guided_reading", title: "G", ...base, basis: "import_graph", items: [{ path: "src/b.ts", why: "Rank #1", why_source: "facts", score: 1 }] },
        { kind: "first_tasks", title: "F", origin: "placeholder", placeholder: null, tasks: [] },
      ] as OnboardingTour["sections"],
    });
    q.data = state({ state: "ready", tour: t });
    const { container } = view();
    expect(container.querySelector("svg[aria-label], svg")).toBeTruthy();
    expect(screen.getByText("pnpm install")).toBeInTheDocument();
    expect(screen.getByText("src/a.ts")).toBeInTheDocument();
    expect(screen.getByText("src/b.ts")).toBeInTheDocument();
    expect(
      screen.getAllByText("Needs the model — no model configured. Configure a provider in Settings and Regenerate.").length,
    ).toBeGreaterThanOrEqual(1);
    // the First tasks card specifically
    const first = container.querySelector("section#first_tasks")!;
    expect(first.textContent).toContain("Needs the model — no model configured. Configure a provider in Settings and Regenerate.");
  });
});

describe("AC-32 / AC-33 / AC-39 / AC-40", () => {
  it.each(["no_clone", "index_missing", "index_partial", "index_failed", "index_disabled"] as OnboardingReason[])(
    "AC-32: reason %s shows a plain-words badge and a Resync action",
    (r) => {
      q.data = state({ state: "ready", tour: tour({ status: "degraded", reasons: [r] }) });
      view();
      expect(screen.getByText(/tour may miss files/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Re-index/ }));
      expect(resync).toHaveBeenCalledTimes(1);
    },
  );

  it("AC-32: model-only reasons show no index badge and no Resync", () => {
    q.data = state({ state: "ready", tour: tour({ status: "skeleton", reasons: ["llm_failed"] }) });
    view();
    expect(screen.queryByRole("button", { name: /Re-index/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/tour may miss files/)).not.toBeInTheDocument();
  });

  it("AC-33: inline error offers Retry that refetches, and keeps the shown tour", () => {
    q.data = state({ state: "ready", tour: tour() });
    q.isError = true;
    q.error = new Error("net");
    view();
    fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("pnpm install")).toBeInTheDocument();
  });

  it("AC-39: empty state has title, body text and CTA", () => {
    q.data = state({});
    view();
    expect(screen.getByText("Generate onboarding tour", { selector: "h1,h2,h3,h4,div,p,span" })).toBeInTheDocument();
    expect(screen.getByText(/DevDigest indexes the repo and writes a guided tour/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate onboarding tour" })).toBeInTheDocument();
  });

  it("AC-40: five collapsible cards in fixed order, all expanded, each with its icon; header click toggles", () => {
    q.data = state({ state: "ready", tour: tour() });
    const { container } = view();
    const titles = ["Architecture overview", "Critical paths", "How to run locally", "Guided reading path", "First tasks"];
    const icons = ["boxes", "activity", "command", "list-checks", "target"];
    const buttons = titles.map((n) => screen.getByRole("button", { name: new RegExp(n, "i") }));
    const sections = Array.from(container.querySelectorAll("section[id]"));
    expect(sections.map((s) => s.querySelector("h3")?.textContent)).toEqual(titles);
    buttons.forEach((b, i) => {
      expect(b).toHaveAttribute("aria-expanded", "true");
      const svg = sections[i]!.querySelector("button svg");
      expect(svg?.getAttribute("class") ?? "").toContain(`lucide-${icons[i]}`);
    });
    fireEvent.click(buttons[1]!);
    expect(buttons[1]).toHaveAttribute("aria-expanded", "false");
    expect(buttons[0]).toHaveAttribute("aria-expanded", "true");
  });
});

describe("AC-41 nav", () => {
  it("AC-41: sidebar has 'Onboarding Tour' (key onboarding-tour, icon Boxes) pointing at the repo-scoped path", () => {
    const items = NAV.flatMap((g: { items: Array<{ key: string; label: string; icon: string; href: string }> }) => g.items);
    const it = items.find((i) => i.key === "onboarding-tour");
    expect(it).toMatchObject({ label: "Onboarding Tour", icon: "Boxes", href: "/repos/:repoId/onboarding" });
  });
});

describe("AC-43 / AC-44", () => {
  it("AC-43: Open uses the repo's current default branch and URL-encodes each path segment", () => {
    render(
      wrap(
        <CriticalPathsSection
          reasons={[]}
          repo={{ fullName: "acme/api", defaultBranch: "trunk" }}
          section={{ kind: "critical_paths", title: "x", ...base, files: [{ path: "src/my dir/a b#1.ts", description: "d", description_source: "facts" }] }}
        />,
      ),
    );
    const a = screen.getByRole("link", { name: "Open" });
    expect(a).toHaveAttribute("href", "https://github.com/acme/api/blob/trunk/src/my%20dir/a%20b%231.ts");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a.getAttribute("rel")).toContain("noopener");
  });

  it("AC-44: the copy confirmation stays visible for at least 1.5 s, then clears", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(
      wrap(
        <HowToRunSection
          section={{ kind: "how_to_run", title: "x", ...base, intro_md: null, steps: [{ command: "docker compose up -d", note: null, source_file: null }] }}
        />,
      ),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /copy 1/i }));
    });
    expect(writeText).toHaveBeenCalledWith("docker compose up -d");
    expect(screen.getByText("Copied")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1400);
    });
    expect(screen.getByText("Copied")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  });
});
