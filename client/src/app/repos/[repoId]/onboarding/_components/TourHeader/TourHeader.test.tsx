import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingTour } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/onboarding.json";
import { ToastProvider } from "@/lib/toast";
import { TourHeader } from "./TourHeader";
import { agoParts } from "./helpers";

afterEach(cleanup);

const tour = (over: Partial<OnboardingTour>): OnboardingTour =>
  ({
    status: "complete",
    reasons: [],
    generated_at: new Date(Date.now() - 2 * 3600_000 - 60_000).toISOString(),
    built_from: { files_indexed: 12450 },
    usage: { provider: "p", model: "m", tokens_in: 4100, tokens_out: 700, cost_usd: 0.012 },
    ...over,
  }) as OnboardingTour;

const ui = (t: OnboardingTour | null, generating = false, onRegenerate = vi.fn()) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: messages }} timeZone="UTC">
      <ToastProvider>
        <TourHeader repoName="payments-api" tour={t} generating={generating} onRegenerate={onRegenerate} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );

describe("TourHeader", () => {
  it("shows files, relative time and usage (AC-37/38)", () => {
    ui(tour({}));
    expect(screen.getByText("Onboarding for payments-api")).toBeInTheDocument();
    expect(screen.getByText("Generated from index of 12,450 files · last refreshed 2h ago")).toBeInTheDocument();
    expect(screen.getByText("4,800 tokens · $0.01")).toBeInTheDocument();
  });

  it("shows a dash for unknown cost and hides usage for skeletons", () => {
    const { unmount } = ui(tour({ usage: { provider: "p", model: "m", tokens_in: 4100, tokens_out: 700, cost_usd: null } }));
    expect(screen.getByText("4,800 tokens · —")).toBeInTheDocument();
    unmount();
    ui(tour({ usage: null, status: "skeleton" }));
    expect(screen.queryByText(/tokens/)).not.toBeInTheDocument();
  });

  it("disables Regenerate with a Regenerating label while generating (AC-46)", () => {
    ui(tour({}), true);
    expect(screen.getByRole("button", { name: /Regenerating…/ })).toBeDisabled();
  });

  it("Regenerate fires the callback; no actions without a tour", () => {
    const fn = vi.fn();
    const { unmount } = ui(tour({}), false, fn);
    fireEvent.click(screen.getByRole("button", { name: /^Regenerate/ }));
    expect(fn).toHaveBeenCalledTimes(1);
    unmount();
    ui(null);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("agoParts buckets", () => {
    const now = Date.now();
    expect(agoParts(new Date(now - 10_000).toISOString(), now).key).toBe("now");
    expect(agoParts(new Date(now - 5 * 60_000).toISOString(), now)).toEqual({ key: "minutes", n: 5 });
    expect(agoParts(new Date(now - 49 * 3600_000).toISOString(), now)).toEqual({ key: "days", n: 2 });
  });
});
