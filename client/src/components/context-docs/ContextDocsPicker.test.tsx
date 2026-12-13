import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDoc, ContextDocContent, ContextDocList } from "@devdigest/shared";
import messages from "../../../messages/en/projectContext.json";

const doc = (path: string, tokens: number, type: ContextDoc["type"] = "docs"): ContextDoc => {
  const name = path.split("/").pop()!;
  return { path, name, dir: path.slice(0, path.length - name.length), type, size: 2048, tokens };
};
const LIST: ContextDocList = {
  globs: ["specs/**/*.md", "docs/**/*.md"],
  cloned: true,
  truncated: false,
  docs: [doc("docs/a.md", 100), doc("docs/b.md", 200), doc("specs/c.md", 1300, "specs")],
};
type Q<T> = { data?: T; isLoading: boolean; isError: boolean };
let REPO_ID: string | null = "repo-1";
let listQ: Q<ContextDocList>;
let contentQ: Q<ContextDocContent>;
const refetch = vi.fn();
const contentRefetch = vi.fn();

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({
    repoId: REPO_ID,
    activeRepo: REPO_ID ? { id: REPO_ID, full_name: "acme/api" } : null,
  }),
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useContextDocs: () => ({ ...listQ, refetch }),
  useContextDocContent: () => ({ ...contentQ, refetch: contentRefetch }),
}));

import { ContextDocsPicker } from "./ContextDocsPicker";

const onSave = vi.fn();
function renderPicker(variant: "agent" | "skill", saved: string[], saving = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ projectContext: messages }}>
      <ContextDocsPicker variant={variant} saved={saved} onSave={onSave} saving={saving} />
    </NextIntlClientProvider>,
  );
}
const rowPaths = () =>
  within(screen.getByTestId("context-docs"))
    .getAllByRole("checkbox")
    .map((c) => c.closest("label")?.textContent ?? "");

beforeEach(() => {
  REPO_ID = "repo-1";
  listQ = { data: LIST, isLoading: false, isError: false };
  contentQ = {
    data: { ...doc("docs/a.md", 100), content: "Hello preview", size: 2048 },
    isLoading: false,
    isError: false,
  };
  onSave.mockReset();
  refetch.mockReset();
});
afterEach(cleanup);

describe("ContextDocsPicker", () => {
  it("lists attached docs first in saved order, then the rest; agent footer counts and tokens", () => {
    renderPicker("agent", ["specs/c.md", "docs/a.md"]);
    expect(rowPaths()).toEqual(["Attach “specs/c.md”", "Attach “docs/a.md”", "Attach “docs/b.md”"]);
    expect(screen.getByText("2 of 3 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 1,400 tokens")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save context" })).toBeDisabled();
    expect(screen.queryByText("Serializes as")).not.toBeInTheDocument();
  });

  it("shows attached paths missing from the repo as 'not in this repo' without a preview button", () => {
    renderPicker("agent", ["gone.md"]);
    expect(screen.getByText("not in this repo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Preview “gone.md”" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preview “docs/a.md”" })).toBeInTheDocument();
    // missing path contributes 0 tokens
    expect(screen.getByText("≈ 0 tokens")).toBeInTheDocument();
  });

  it("attach + detach + keyboard reorder produce the ordered payload on Save", () => {
    renderPicker("agent", ["docs/a.md", "docs/b.md"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “specs/c.md”" }));
    // move b above a via ArrowUp on its handle
    const handle = screen.getByRole("button", { name: /Reorder “docs\/b.md”/ });
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(rowPaths().slice(0, 3)).toEqual(["Attach “docs/b.md”", "Attach “docs/a.md”", "Attach “specs/c.md”"]);
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save context" }));
    expect(onSave).toHaveBeenCalledWith(["docs/b.md", "docs/a.md", "specs/c.md"]);
  });

  it("ArrowDown moves an attached row later; detaching removes it from the payload", () => {
    renderPicker("agent", ["docs/a.md", "docs/b.md"]);
    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder “docs\/a.md”/ }), { key: "ArrowDown" });
    expect(rowPaths().slice(0, 2)).toEqual(["Attach “docs/b.md”", "Attach “docs/a.md”"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “docs/b.md”" }));
    fireEvent.click(screen.getByRole("button", { name: "Save context" }));
    expect(onSave).toHaveBeenCalledWith(["docs/a.md"]);
  });

  it("drag handle of an unattached doc is disabled", () => {
    renderPicker("agent", []);
    expect(screen.getByRole("button", { name: /Reorder “docs\/a.md”/ })).toBeDisabled();
  });

  it("Save is disabled again when the draft returns to the saved state", () => {
    renderPicker("agent", ["docs/a.md"]);
    const cb = screen.getByRole("checkbox", { name: "Attach “docs/a.md”" });
    fireEvent.click(cb);
    expect(screen.getByRole("button", { name: "Save context" })).toBeEnabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “docs/a.md”" }));
    expect(screen.getByRole("button", { name: "Save context" })).toBeDisabled();
  });

  it("shows 'Saving…' and disables Save while saving", () => {
    renderPicker("agent", ["docs/a.md"], true);
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  });

  it("filter narrows by path case-insensitively and shows a no-match message", () => {
    renderPicker("agent", []);
    const f = screen.getByLabelText("Filter documents…");
    fireEvent.change(f, { target: { value: "SPECS" } });
    expect(rowPaths()).toEqual(["Attach “specs/c.md”"]);
    fireEvent.change(f, { target: { value: "zzz" } });
    expect(screen.getByText("No documents match “zzz”.")).toBeInTheDocument();
  });

  it("skill variant shows the serialization block and attached-only count, no 'N of M'", () => {
    renderPicker("skill", ["docs/b.md", "docs/a.md"]);
    expect(screen.getByText("Project context to use")).toBeInTheDocument();
    expect(screen.getByText("2 attached")).toBeInTheDocument();
    expect(screen.getByText("Serializes as")).toBeInTheDocument();
    expect(screen.getByTestId("context-serialized").textContent).toBe(
      "## Project context\n- docs/b.md\n- docs/a.md",
    );
  });

  it("skill variant hides the serialization block when nothing is attached", () => {
    renderPicker("skill", []);
    expect(screen.queryByText("Serializes as")).not.toBeInTheDocument();
  });

  it("resets the draft when the saved attachment changes", () => {
    const { rerender } = renderPicker("agent", ["docs/a.md"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Attach “docs/b.md”" }));
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    rerender(
      <NextIntlClientProvider locale="en" messages={{ projectContext: messages }}>
        <ContextDocsPicker variant="agent" saved={["docs/b.md"]} onSave={onSave} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    expect(rowPaths()[0]).toBe("Attach “docs/b.md”");
  });

  it("Preview opens the doc modal with rendered content and meta", () => {
    renderPicker("agent", []);
    fireEvent.click(screen.getByRole("button", { name: "Preview “docs/a.md”" }));
    expect(screen.getByText("Hello preview")).toBeInTheDocument();
    expect(screen.getByText("docs · 100 tokens · 2.0 KB")).toBeInTheDocument();
  });

  it("preview modal shows an error with retry", () => {
    contentQ = { isLoading: false, isError: true };
    renderPicker("agent", []);
    fireEvent.click(screen.getByRole("button", { name: "Preview “docs/a.md”" }));
    expect(screen.getByText("Could not load this document.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(contentRefetch).toHaveBeenCalled();
  });

  it("no repo selected → empty state", () => {
    REPO_ID = null;
    renderPicker("agent", []);
    expect(screen.getByText("No repo selected")).toBeInTheDocument();
  });

  it("loading → no list", () => {
    listQ = { isLoading: true, isError: false };
    renderPicker("agent", []);
    expect(screen.queryByTestId("context-docs")).not.toBeInTheDocument();
    expect(screen.queryByText("Project context")).not.toBeInTheDocument();
  });

  it("error → message and retry refetches", () => {
    listQ = { isLoading: false, isError: true };
    renderPicker("agent", []);
    expect(screen.getByText("Could not load project documents.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("not cloned and empty states", () => {
    listQ = { data: { ...LIST, docs: [], cloned: false }, isLoading: false, isError: false };
    const { unmount } = renderPicker("agent", []);
    expect(screen.getByText("Repo not cloned yet")).toBeInTheDocument();
    unmount();
    listQ = { data: { ...LIST, docs: [], cloned: true }, isLoading: false, isError: false };
    renderPicker("agent", []);
    expect(screen.getByText("No project documents found")).toBeInTheDocument();
    expect(screen.getByText(/specs\/\*\*\/\*\.md, docs\/\*\*\/\*\.md/)).toBeInTheDocument();
  });

  it("shows the truncation notice", () => {
    listQ = { data: { ...LIST, truncated: true }, isLoading: false, isError: false };
    renderPicker("agent", []);
    expect(screen.getByText(/Showing the first 3 documents/)).toBeInTheDocument();
  });
});
