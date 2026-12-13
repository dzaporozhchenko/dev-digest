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

import { FirstTasksSection } from "./FirstTasksSection";

describe("FirstTasksSection", () => {
  it("renders task cards with complexity badges", () => {
    wrap(
      <FirstTasksSection
        reasons={[]}
        section={{ kind: "first_tasks", title: "x", ...base, tasks: [{ title: "Add probe", scope: "src/h.ts", complexity: "low" }, { title: "Tests", scope: null, complexity: "medium" }] }}
      />,
    );
    expect(screen.getByText("Add probe")).toBeTruthy();
    expect(screen.getByText("Low complexity")).toBeTruthy();
    expect(screen.getByText("Medium complexity")).toBeTruthy();
  });

  it("shows needs-model placeholder when empty", () => {
    wrap(<FirstTasksSection reasons={["llm_failed"]} section={{ kind: "first_tasks", title: "x", origin: "placeholder", placeholder: null, tasks: [] }} />);
    expect(screen.getByText(/model call failed/)).toBeTruthy();
  });
});
