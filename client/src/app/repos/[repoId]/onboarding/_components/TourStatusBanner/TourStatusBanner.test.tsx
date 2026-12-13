import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingReason, OnboardingTour, OnboardingTourState } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/onboarding.json";
import { TourStatusBanner } from "./TourStatusBanner";

afterEach(cleanup);

const tour = (reasons: OnboardingReason[]) =>
  ({ reasons, generated_at: "2026-11-28T10:00:00.000Z" }) as OnboardingTour;

function ui(p: Partial<React.ComponentProps<typeof TourStatusBanner>>) {
  const props = {
    tour: tour([]),
    stale: false,
    lastAttempt: null as OnboardingTourState["last_attempt"],
    generating: false,
    resyncing: false,
    onRegenerate: vi.fn(),
    onResync: vi.fn(),
    ...p,
  };
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: messages }} timeZone="UTC">
      <TourStatusBanner {...props} />
    </NextIntlClientProvider>,
  );
  return props;
}

describe("TourStatusBanner", () => {
  it("names an index reason and Resync fires (AC-32)", () => {
    const p = ui({ tour: tour(["index_partial", "llm_failed"]) });
    expect(screen.getByText("Index partial — tour may miss files")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Re-index/ }));
    expect(p.onResync).toHaveBeenCalledTimes(1);
  });

  it("shows nothing for a clean tour", () => {
    ui({});
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("stale hint offers Regenerate", () => {
    const p = ui({ stale: true });
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(p.onRegenerate).toHaveBeenCalled();
  });

  it("keeps the last-attempt notice visible, even while generating", () => {
    ui({
      generating: true,
      lastAttempt: { at: "x", outcome: "failed", reason: "llm_failed", message: null },
    });
    expect(screen.getByText(/Regenerate failed — showing tour from Nov 28, 2026/)).toBeInTheDocument();
  });

  it("first-attempt failure: banner with message and Retry", () => {
    const p = ui({
      tour: null,
      lastAttempt: { at: "x", outcome: "failed", reason: "llm_failed", message: "boom" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Generation failed — no tour yet — boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(p.onRegenerate).toHaveBeenCalled();
  });
});
