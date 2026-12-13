import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, ContextDocList } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/projectContext.json";
import { ToastProvider } from "../../../../../../../lib/toast";

const LIST: ContextDocList = {
  globs: ["docs/**/*.md"],
  cloned: true,
  truncated: false,
  docs: [
    { path: "docs/a.md", name: "a.md", dir: "docs/", type: "docs", size: 10, tokens: 5 },
    { path: "docs/b.md", name: "b.md", dir: "docs/", type: "docs", size: 10, tokens: 7 },
  ],
};
const listResult = { data: LIST, isLoading: false, isError: false, refetch: vi.fn() };
const mutate = vi.fn();
let pending = false;

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repoId: "r1", activeRepo: { id: "r1", full_name: "acme/api" } }),
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useContextDocs: () => listResult,
  useContextDocContent: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate, isPending: pending }),
}));

import { ContextTab } from "./ContextTab";

function renderTab(agent: Partial<Agent>) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ projectContext: messages }}>
      <ToastProvider>
        <ContextTab agent={{ id: "ag1", name: "A", ...agent } as Agent} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mutate.mockReset();
  pending = false;
});
afterEach(cleanup);

describe("ContextTab", () => {
  it("saves the ordered paths through useUpdateAgent with a {context_docs} patch", () => {
    renderTab({ context_docs: ["docs/a.md"] });
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “docs/b.md”" }));
    fireEvent.click(screen.getByRole("button", { name: "Save context" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]![0]).toEqual({
      id: "ag1",
      patch: { context_docs: ["docs/a.md", "docs/b.md"] },
    });
  });

  it("treats a missing context_docs as nothing attached", () => {
    renderTab({});
    expect(screen.getByText("0 of 2 attached")).toBeInTheDocument();
  });

  it("shows a success toast after the mutation succeeds", async () => {
    mutate.mockImplementation((_v, opts) => opts.onSuccess());
    renderTab({ context_docs: [] });
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “docs/a.md”" }));
    fireEvent.click(screen.getByRole("button", { name: "Save context" }));
    expect(await screen.findByText("Project context saved")).toBeInTheDocument();
  });

  it("disables saving while the update is pending", () => {
    pending = true;
    renderTab({ context_docs: ["docs/a.md"] });
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  });
});
