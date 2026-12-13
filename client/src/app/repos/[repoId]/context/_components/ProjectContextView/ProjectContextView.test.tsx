import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDoc, ContextDocList } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/projectContext.json";

const doc = (path: string, type: ContextDoc["type"]): ContextDoc => ({
  path, name: path.split("/").pop()!, dir: "", type, size: 10, tokens: 5,
});
const LIST: ContextDocList = {
  globs: ["specs/**/*.md", "docs/**/*.md"],
  cloned: true,
  truncated: false,
  docs: [doc("docs/arch.md", "docs"), doc("specs/prd.md", "specs"), doc("insights/x.md", "insights")],
};
type Q<T> = { data?: T; isLoading: boolean; isError: boolean };
let listQ: Q<ContextDocList>;
let contentQ: Q<{ content: string }>;
let AGENTS: { name: string; context_docs?: string[] }[];
let SKILLS: { name: string; context_docs?: string[] }[];
let SEARCH = "";
let NOT_FOUND = false;
const refetch = vi.fn();
const replace = vi.fn();
const contentSpy = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "repo-1" }),
  useSearchParams: () => new URLSearchParams(SEARCH),
  useRouter: () => ({ replace }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/repo-not-found", () => ({ RepoNotFound: () => <div>repo-not-found</div> }));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => NOT_FOUND }));
vi.mock("@/lib/hooks", () => ({
  useContextDocs: () => ({ ...listQ, refetch }),
  useContextDocContent: (r: string, p: string | null) => {
    contentSpy(r, p);
    return { ...contentQ, refetch: vi.fn() };
  },
  useAgents: () => ({ data: AGENTS }),
  useSkills: () => ({ data: SKILLS }),
}));

import { ProjectContextView } from "./ProjectContextView";

const renderView = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ projectContext: messages }}>
      <ProjectContextView />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  listQ = { data: LIST, isLoading: false, isError: false };
  contentQ = { data: { content: "Body of the doc" }, isLoading: false, isError: false };
  AGENTS = [
    { name: "Sec", context_docs: ["specs/prd.md"] },
    { name: "Perf", context_docs: ["specs/prd.md", "docs/arch.md"] },
  ];
  SKILLS = [{ name: "conv", context_docs: ["specs/prd.md"] }];
  SEARCH = "";
  NOT_FOUND = false;
  replace.mockReset();
  refetch.mockReset();
  contentSpy.mockReset();
});
afterEach(cleanup);

describe("ProjectContextView", () => {
  it("groups docs by type in fixed order and shows the count and globs", () => {
    renderView();
    const nav = within(screen.getByTestId("context-doc-list"));
    const labels = nav.getAllByText(/^(specs|docs|insights|other)$/).map((e) => e.textContent);
    expect(labels).toEqual(["specs", "docs", "insights"]);
    expect(screen.getByText("3 documents")).toBeInTheDocument();
    expect(screen.getByText("specs/**/*.md, docs/**/*.md")).toBeInTheDocument();
  });

  it("selects the first doc (list order) by default and previews its content", () => {
    renderView();
    expect(contentSpy).toHaveBeenCalledWith("repo-1", "docs/arch.md");
    expect(screen.getByText("Body of the doc")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "docs/arch.md" })).toHaveAttribute("aria-current", "page");
  });

  it("honours ?doc= and shows 'Used by N agents · M skills'", () => {
    SEARCH = "doc=specs%2Fprd.md";
    renderView();
    expect(contentSpy).toHaveBeenLastCalledWith("repo-1", "specs/prd.md");
    expect(screen.getByText("Used by 2 agents · 1 skill")).toBeInTheDocument();
  });

  it("singular agent and zero skills", () => {
    SEARCH = "doc=docs%2Farch.md";
    renderView();
    expect(screen.getByText("Used by 1 agent · 0 skills")).toBeInTheDocument();
  });

  it("an unattached doc shows 'not attached' and the attach hint", () => {
    SEARCH = "doc=insights%2Fx.md";
    renderView();
    expect(screen.getByText("Not attached to any agent or skill")).toBeInTheDocument();
    expect(screen.getByText(/Attach documents in an agent's Context tab/)).toBeInTheDocument();
  });

  it("clicking a doc routes to ?doc=<path>, preserving other params", () => {
    SEARCH = "foo=1";
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "specs/prd.md" }));
    expect(replace).toHaveBeenCalledTimes(1);
    const url = replace.mock.calls[0]![0] as string;
    expect(url.startsWith("/repos/repo-1/context?")).toBe(true);
    const sp = new URLSearchParams(url.split("?")[1]);
    expect(sp.get("doc")).toBe("specs/prd.md");
    expect(sp.get("foo")).toBe("1");
  });

  it("?doc= pointing at an unknown path shows the select-a-document prompt", () => {
    SEARCH = "doc=nope.md";
    renderView();
    expect(screen.getByText("Select a document to preview it.")).toBeInTheDocument();
  });

  it("content error offers retry text", () => {
    contentQ = { isLoading: false, isError: true };
    renderView();
    expect(screen.getByText("Couldn’t load project documents")).toBeInTheDocument();
  });

  it("list error → error state with retry", () => {
    listQ = { isLoading: false, isError: true };
    renderView();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("empty and not-cloned states", () => {
    listQ = { data: { ...LIST, docs: [] }, isLoading: false, isError: false };
    const { unmount } = renderView();
    expect(screen.getByText("No spec files yet")).toBeInTheDocument();
    unmount();
    listQ = { data: { ...LIST, docs: [], cloned: false }, isLoading: false, isError: false };
    renderView();
    expect(screen.getByText("Repo not cloned yet")).toBeInTheDocument();
  });

  it("loading hides the list; unknown repo renders RepoNotFound", () => {
    listQ = { isLoading: true, isError: false };
    const { unmount } = renderView();
    expect(screen.queryByTestId("context-doc-list")).not.toBeInTheDocument();
    unmount();
    NOT_FOUND = true;
    renderView();
    expect(screen.getByText("repo-not-found")).toBeInTheDocument();
  });
});
