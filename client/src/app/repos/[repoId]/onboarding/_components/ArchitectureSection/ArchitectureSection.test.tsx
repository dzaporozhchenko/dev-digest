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

import { ArchitectureSection } from "./ArchitectureSection";

describe("ArchitectureSection", () => {
  it("renders body markdown without links and the diagram", () => {
    const { container } = wrap(
      <ArchitectureSection
        reasons={[]}
        section={{
          kind: "architecture_overview", title: "x", ...base,
          body_md: "Hello [evil](https://evil.example) <script>1</script>",
          diagram: { nodes: [{ id: "a", label: "a", files: 1 }], edges: [], truncated: false },
        }}
      />,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("shows placeholders for missing body and graph", () => {
    wrap(
      <ArchitectureSection
        reasons={["llm_unconfigured"]}
        section={{ kind: "architecture_overview", title: "x", origin: "placeholder", placeholder: null, body_md: null, diagram: null }}
      />,
    );
    expect(screen.getByText(/Needs the model — no model configured/)).toBeTruthy();
    expect(screen.getByText("No import graph available")).toBeTruthy();
  });

  it("llm_invalid with a model selected does not ask to configure a provider", () => {
    wrap(
      <ArchitectureSection
        reasons={["llm_invalid"]}
        section={{ kind: "architecture_overview", title: "x", origin: "placeholder", placeholder: null, body_md: null, diagram: null }}
      />,
    );
    const note = screen.getByText(/Needs the model — model returned invalid output/);
    expect(note.textContent).toContain("Regenerate, or pick another model in Settings → Feature Models.");
    expect(note.textContent).not.toContain("Configure a provider");
  });
});
