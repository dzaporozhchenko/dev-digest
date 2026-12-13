import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/onboarding.json";
const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
afterEach(cleanup);
const repo = { fullName: "acme/api", defaultBranch: "main" };
const base = { origin: "facts" as const, placeholder: null };

import { HowToRunSection } from "./HowToRunSection";

describe("HowToRunSection", () => {
  it("copies a command and shows Copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    wrap(
      <HowToRunSection
        section={{ kind: "how_to_run", title: "x", ...base, intro_md: null, steps: [{ command: "pnpm install", note: null, source_file: null }] }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /copy 1/i }));
    await waitFor(() => expect(screen.getByText("Copied")).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith("pnpm install");
  });

  it("shows placeholder with no steps", () => {
    wrap(<HowToRunSection section={{ kind: "how_to_run", title: "x", ...base, intro_md: null, steps: [] }} />);
    expect(screen.getByText("No scripts or manifests found")).toBeTruthy();
  });
});
