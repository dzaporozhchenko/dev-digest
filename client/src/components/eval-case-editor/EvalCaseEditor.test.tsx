import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/evalCase.json";
import { ApiError } from "@/lib/api";

const create = vi.fn();
const update = vi.fn();
vi.mock("@/lib/hooks/eval", () => ({
  useCreateEvalCase: () => ({ mutate: create, isPending: false }),
  useUpdateEvalCase: () => ({ mutate: update, isPending: false }),
  useEvalDraft: () => ({}),
}));

import { EvalCaseEditor } from "./EvalCaseEditor";

const exp = (kind: "must_find" | "must_not_flag") => ({
  kind,
  file: "src/a.ts",
  start_line: 3,
  end_line: 4,
  title: "Hardcoded key",
});
const draft = (kind: "must_find" | "must_not_flag") =>
  ({
    name: "hardcoded-key",
    input_diff: "@@ -1 +1 @@\n+const k = 1;",
    input_meta: { title: "Add key", body: null },
    expectations: [exp(kind)],
    agent_id: "a1",
    agent_name: "Security Reviewer",
    source_finding_id: "f1",
    diff_trimmed_to: null,
    existing_case_id: null,
    requires_confirmation: kind === "must_not_flag",
  }) as never;

function renderEditor(props: Partial<React.ComponentProps<typeof EvalCaseEditor>> = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={{ evalCase: messages }}>
      <EvalCaseEditor agentId="a1" agentName="Security Reviewer" onClose={vi.fn()} {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  create.mockReset();
  update.mockReset();
});
afterEach(cleanup);

describe("EvalCaseEditor", () => {
  it("AC-2: accepted-finding draft is prefilled with one must_find and Save is enabled", () => {
    renderEditor({ draft: draft("must_find") });
    // prefilled name, agent subtitle, and a single must_find in the JSON
    expect(screen.getByDisplayValue("hardcoded-key")).toBeInTheDocument();
    expect(screen.getByText(/Security Reviewer/)).toBeInTheDocument();
    const parsed = JSON.parse((screen.getByLabelText("Expected output") as HTMLTextAreaElement).value);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].kind).toBe("must_find");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("AC-3: dismissed draft keeps Save disabled until the confirmation is checked", () => {
    renderEditor({ draft: draft("must_not_flag") });
    // Draft badge and disabled Save before confirmation
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("The agent must not flag this location"));
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("AC-9: New eval case opens empty and Finding skeleton inserts one expectation", () => {
    renderEditor();
    // empty name, then skeleton adds exactly one expectation
    expect(screen.getByLabelText("Name")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Finding skeleton" }));
    const parsed = JSON.parse((screen.getByLabelText("Expected output") as HTMLTextAreaElement).value);
    expect(parsed).toHaveLength(1);
  });

  it("AC-10: invalid JSON shows the badge and disables Save", () => {
    renderEditor({ draft: draft("must_find") });
    // valid first, then broken text flips badge and Save
    expect(screen.getByText("valid JSON")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Expected output"), { target: { value: "[{" } });
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("AC-11: a 422 from save keeps the typed input and shows the message", async () => {
    // mutate rejects through its onError callback
    create.mockImplementation((_i, o) => o.onError(new ApiError("name already used", 409, "conflict", { field: "name" })));
    renderEditor({ draft: draft("must_find") });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "my-edited-name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("name already used");
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue("my-edited-name"));
  });

  it("AC-4: existing case replaces Save with Open existing case", () => {
    const onOpenExisting = vi.fn();
    renderEditor({ draft: { ...(draft("must_find") as object), existing_case_id: "c9" } as never, onOpenExisting });
    // Save is gone, the open action passes the existing id
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open existing case" }));
    expect(onOpenExisting).toHaveBeenCalledWith("c9");
  });
});
