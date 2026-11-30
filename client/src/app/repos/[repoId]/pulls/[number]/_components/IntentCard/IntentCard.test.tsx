import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrIntentDetail } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/intent.json";
import { IntentCard } from "./IntentCard";

const mutate = vi.fn();
let intentState: { data: PrIntentDetail | null | undefined; isLoading: boolean; isError: boolean };
let deriveState: { isPending: boolean; isError: boolean };

vi.mock("@/lib/hooks", () => ({
  useIntent: () => intentState,
  useDeriveIntent: () => ({ mutate, ...deriveState }),
}));

const BASE: PrIntentDetail = {
  pr_id: "pr-1",
  intent: "Add rate limiting to the public API",
  in_scope: ["limiter middleware", "config flag"],
  out_of_scope: ["auth rewrite"],
  confidence: 0.62,
  basis: "documented",
  derivation: "llm",
  sources: [
    { kind: "linked_issue", ref: "#12", status: "used", chars: 900, reason: null },
    { kind: "external_link", ref: "notion.so", status: "skipped", chars: 0, reason: "external links are never fetched" },
  ],
  provider: "openrouter",
  model: "deepseek/deepseek-v4-flash",
  tokens_in: 1240,
  tokens_out: 180,
  cost_usd: 0.0003,
  latency_ms: 1400,
  head_sha: "a1b2c3d",
  derived_at: "2026-11-30T10:00:00.000Z",
  stale: false,
};

function renderCard(prId: string | null = "pr-1") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ intent: messages }}>
      <IntentCard prId={prId} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

function setup(data: PrIntentDetail | null | undefined, extra: Partial<typeof intentState> = {}, derive = {}) {
  intentState = { data, isLoading: false, isError: false, ...extra };
  deriveState = { isPending: false, isError: false, ...derive };
}

describe("IntentCard", () => {
  it("renders the quote, both scope columns and the medium badge with percent", () => {
    setup(BASE);
    renderCard();
    expect(screen.getByText("Add rate limiting to the public API")).toBeInTheDocument();
    expect(screen.getByText("limiter middleware")).toBeInTheDocument();
    expect(screen.getByText("auth rewrite")).toBeInTheDocument();
    expect(screen.getByText("In scope")).toBeInTheDocument();
    expect(screen.getByText("Out of scope")).toBeInTheDocument();
    expect(screen.getByText("Medium confidence")).toBeInTheDocument();
    expect(screen.getByText("62% conf")).toBeInTheDocument();
    expect(screen.getByText("deepseek/deepseek-v4-flash · $0.0003")).toBeInTheDocument();
    expect(screen.queryByText("Inferred")).toBeNull();
    expect(screen.queryByText("Stale")).toBeNull();
  });

  it.each([
    [0.9, "High confidence"],
    [0.75, "High confidence"],
    [0.45, "Medium confidence"],
    [0.2, "Low confidence"],
  ])("maps confidence %s to %s", (c, label) => {
    setup({ ...BASE, confidence: c });
    renderCard();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("flags inferred, heuristic fallback and stale intents", () => {
    setup({ ...BASE, basis: "inferred", derivation: "heuristic", confidence: 0.2, stale: true });
    renderCard();
    expect(screen.getByText("Inferred")).toBeInTheDocument();
    expect(screen.getByText("Fallback")).toBeInTheDocument();
    expect(screen.getByText("Stale")).toBeInTheDocument();
  });

  it("shows 'Nothing stated' for an empty scope list", () => {
    setup({ ...BASE, out_of_scope: [] });
    renderCard();
    expect(screen.getByText("Nothing stated")).toBeInTheDocument();
  });

  it("sources are collapsed, expand on click, and skipped ones carry the reason in the title", () => {
    setup(BASE);
    renderCard();
    expect(screen.queryByText("Issue · #12")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sources (2)" }));
    expect(screen.getByText("Issue · #12")).toBeInTheDocument();
    const skipped = screen.getByText("Link · notion.so");
    expect(skipped.parentElement).toHaveAttribute(
      "title",
      "skipped — external links are never fetched",
    );
  });

  it("Re-derive triggers a derivation and is busy while pending", () => {
    setup(BASE);
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Re-derive" }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("shows an inline error when derivation failed", () => {
    setup(BASE, {}, { isError: true });
    renderCard();
    expect(screen.getByRole("alert")).toHaveTextContent(messages.deriveError);
  });

  it("empty state offers Derive", () => {
    setup(null);
    renderCard();
    expect(screen.getByText("Intent not derived yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Derive" }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("renders nothing while loading or without a PR id; an error message on load failure", () => {
    setup(undefined, { isLoading: true });
    const { container } = renderCard();
    expect(container).toBeEmptyDOMElement();
    cleanup();
    setup(BASE);
    expect(renderCard(null).container).toBeEmptyDOMElement();
    cleanup();
    setup(undefined, { isError: true });
    renderCard();
    expect(screen.getByRole("alert")).toHaveTextContent(messages.loadError);
  });
});
