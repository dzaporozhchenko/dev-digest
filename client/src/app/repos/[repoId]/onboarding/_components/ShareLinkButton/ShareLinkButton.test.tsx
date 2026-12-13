import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/onboarding.json";
import { ToastProvider } from "@/lib/toast";
import { ShareLinkButton } from "./ShareLinkButton";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ui = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: messages }} timeZone="UTC">
      <ToastProvider>
        <ShareLinkButton />
      </ToastProvider>
    </NextIntlClientProvider>,
  );

describe("ShareLinkButton", () => {
  it("copies the URL and toasts the local-only note", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    ui();
    fireEvent.click(screen.getByRole("button", { name: /Share link/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(window.location.href));
    expect(await screen.findByText(/opens on machines running this DevDigest/)).toBeInTheDocument();
  });

  it("falls back to a readonly field when the clipboard is unavailable", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    ui();
    fireEvent.click(screen.getByRole("button", { name: /Share link/ }));
    const input = (await screen.findByLabelText("Copy this link")) as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe(window.location.href);
  });
});
