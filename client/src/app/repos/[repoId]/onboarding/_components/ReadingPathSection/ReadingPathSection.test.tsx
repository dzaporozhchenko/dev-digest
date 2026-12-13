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

import { ReadingPathSection } from "./ReadingPathSection";

describe("ReadingPathSection", () => {
  it("renders a numbered list with Open links", () => {
    const { container } = wrap(
      <ReadingPathSection
        repo={repo}
        section={{ kind: "guided_reading", title: "x", ...base, basis: "key_files", items: [{ path: "a.ts", why: "first", why_source: "facts", score: null }, { path: "b.ts", why: "second", why_source: "facts", score: null }] }}
      />,
    );
    expect(container.querySelectorAll("ol > li")).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "Open" })).toHaveLength(2);
  });

  it("shows the no-reading-path placeholder for basis none", () => {
    wrap(<ReadingPathSection repo={repo} section={{ kind: "guided_reading", title: "x", ...base, basis: "none", items: [] }} />);
    expect(screen.getByText("No reading path available")).toBeTruthy();
  });
});
