import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillDetail } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { ToastProvider } from "../../../../lib/toast";

// The Project Context section has its own tests (components/context-docs).
vi.mock("../../../../components/context-docs", () => ({ ContextDocsPicker: () => null }));

vi.mock("../../../../lib/hooks/skills", () => ({
  useCreateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteSkill: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { SkillDrawer } from "./SkillDrawer";

afterEach(cleanup);

/** A skill body is somebody else's text (manual or imported) — render it inert. */
const HOSTILE_BODY = [
  "# Looks harmless",
  "",
  '<script>window.__pwned = true</script>',
  '<img src="x" onerror="window.__pwned = true">',
  '<a href="https://evil.example" onclick="window.__pwned = true">raw anchor</a>',
  "",
  "[click me](javascript:alert(1)) and [data](data:text/html;base64,PHNjcmlwdD4=)",
  "",
  "![tracker](https://evil.example/pixel.png)",
].join("\n");

const skill: SkillDetail = {
  id: "s1",
  name: "hostile",
  description: "d",
  type: "custom",
  source: "imported_file",
  body: HOSTILE_BODY,
  enabled: true,
  version: 1,
  agent_count: 0,
  created_at: "",
  updated_at: "",
};

describe("SkillDrawer — untrusted skill body", () => {
  it("renders raw HTML as text and neutralises script URLs and images", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
        <ToastProvider>
          <SkillDrawer skill={skill} onClose={() => {}} />
        </ToastProvider>
      </NextIntlClientProvider>,
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Looks harmless" })).toBeInTheDocument();

    // No HTML element was created from the raw markup …
    expect(dialog.querySelector("script")).toBeNull();
    expect(dialog.querySelector("img")).toBeNull();
    expect(dialog.querySelector("[onerror], [onclick]")).toBeNull();
    expect(dialog.querySelector('a[href^="https://evil.example"]')).toBeNull();
    // … it is shown as literal text instead.
    expect(dialog.textContent).toContain("<script>window.__pwned = true</script>");

    // javascript:/data: links keep their label but lose the URL.
    for (const label of ["click me", "data"]) {
      const href = within(dialog).getByText(label).closest("a")?.getAttribute("href") ?? "";
      expect(href).not.toMatch(/^(javascript|data):/i);
    }
    // Markdown images are an inert placeholder, never fetched.
    expect(within(dialog).getByTestId("md-image-placeholder")).toHaveTextContent("[image: tracker]");
    expect((window as { __pwned?: boolean }).__pwned).toBeUndefined();
  });
});

describe("SkillDrawer — third-party notice", () => {
  const renderWith = (source: SkillDetail["source"]) =>
    render(
      <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
        <ToastProvider>
          <SkillDrawer skill={{ ...skill, body: "# Rules", source }} onClose={() => {}} />
        </ToastProvider>
      </NextIntlClientProvider>,
    );

  it.each(["imported_file", "imported_url", "community"] as const)("warns for %s skills", (source) => {
    renderWith(source);
    expect(screen.getByText(/someone else's instructions/)).toBeInTheDocument();
  });

  it.each(["manual", "extracted"] as const)("does not warn for %s skills", (source) => {
    renderWith(source);
    expect(screen.queryByText(/someone else's instructions/)).not.toBeInTheDocument();
  });
});
