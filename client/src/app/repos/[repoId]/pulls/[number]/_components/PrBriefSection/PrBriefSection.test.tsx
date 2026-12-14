import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import brief from "../../../../../../../../messages/en/brief.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";

let state: any;
const generate = vi.fn();
vi.mock("@/lib/hooks/brief", () => ({
  usePrBrief: () => ({ data: state, timedOut: false }),
  useGeneratePrBrief: () => ({ mutate: generate, isPending: false }),
}));
vi.mock("../IntentCard", () => ({ IntentCard: () => <div data-testid="intent" /> }));
vi.mock("../BlastRadiusCard", () => ({ BlastRadiusCard: () => <div data-testid="blast" /> }));

import { PrBriefSection } from "./PrBriefSection";

afterEach(() => {
  cleanup();
  generate.mockReset();
});

const record = {
  generated_at: "2026-01-01T00:00:00Z",
  summary: "Summary text",
  risks: [{ kind: "security", title: "Leak", explanation: "x", severity: "high", file_refs: [] }],
  review_focus: [{ file: "src/a.ts", line: 3, reason: "check" }],
};
const review: any = { kind: "review", verdict: "comment", summary: "long", score: 5, findings: [], agent_name: "A" };

const renderIt = (onOpen = vi.fn(), reviews: any[] = [review]) => {
  render(
    <NextIntlClientProvider locale="en" messages={{ brief, prReview, shell }}>
      <PrBriefSection prId="p" headSha="h" files={[{ path: "src/a.ts" } as any]} reviews={reviews} onOpenInDiff={onOpen} />
    </NextIntlClientProvider>,
  );
  return onOpen;
};

describe("PrBriefSection", () => {
  it("AC-1/4: none state offers Generate", () => {
    state = { state: "none", brief: null, job: null, stale: false, last_attempt: null };
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Generate brief" }));
    expect(generate).toHaveBeenCalled();
  });

  it("AC-37: DOM order summary → grid → review focus; focus click opens diff", () => {
    state = { state: "ready", brief: record, job: null, stale: false, last_attempt: null };
    const onOpen = renderIt();
    const summary = screen.getByText("Summary text");
    const intent = screen.getByTestId("intent");
    const focus = screen.getByText(brief.reviewFocus);
    expect(summary.compareDocumentPosition(intent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(intent.compareDocumentPosition(focus) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open src\/a.ts at line 3/ }));
    expect(onOpen).toHaveBeenCalledWith("src/a.ts", 3);
  });

  it("AC-35: stale notice", () => {
    state = { state: "ready", brief: record, job: null, stale: true, last_attempt: null };
    renderIt();
    expect(screen.getByText(brief.stale)).toBeTruthy();
  });

  it("AC-9: failure keeps old brief, keyed reason + Retry", () => {
    state = { state: "ready", brief: record, job: null, stale: false, last_attempt: { at: "x", reason: "llm_failed", message: "secret" } };
    renderIt();
    expect(screen.getByText(brief.reason.llm_failed)).toBeTruthy();
    expect(screen.queryByText("secret")).toBeNull();
    expect(screen.getByText("Summary text")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(generate).toHaveBeenCalled();
  });

  it("AC-38: unconfigured links to Settings", () => {
    state = { state: "none", brief: null, job: null, stale: false, last_attempt: { at: "x", reason: "llm_unconfigured", message: null } };
    renderIt();
    expect(screen.getByRole("link", { name: "Open Settings" }).getAttribute("href")).toContain("/settings");
  });

  it("AC-13: generating shows a live status", () => {
    state = { state: "generating", brief: null, job: { id: "j", status: "running", started_at: null }, stale: false, last_attempt: null };
    renderIt();
    expect(document.querySelector("[aria-live=polite]")?.textContent).toContain("Generating");
  });
});
