import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillImportPreview } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { ToastProvider } from "../../../../lib/toast";

const PREVIEW: SkillImportPreview = {
  name: "api-versioning-policy",
  description: "When a diff changes a public route, flag unversioned breaking changes.",
  type: "convention",
  body: "# API versioning policy\n\nRules.",
  source_file: "api-versioning-policy/SKILL.md",
  ignored_files: ["api-versioning-policy/scripts/install.sh"],
  warnings: ["1 executable file(s) in the archive were ignored — they are never run or stored."],
};

const parseMutate = vi.fn((_f: File, opts: { onSuccess: (p: SkillImportPreview) => void }) =>
  opts.onSuccess(PREVIEW),
);
const createMutate = vi.fn();

vi.mock("../../../../lib/hooks/skills", () => ({
  useImportSkillPreview: () => ({ mutate: parseMutate, isPending: false, reset: vi.fn() }),
  useCreateSkill: () => ({ mutate: createMutate, isPending: false }),
}));

import { SkillImportModal } from "./SkillImportModal";

function renderModal() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <ToastProvider>
        <SkillImportModal onClose={() => {}} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  parseMutate.mockClear();
  createMutate.mockClear();
});
afterEach(cleanup);

describe("SkillImportModal", () => {
  it("previews an upload, lists ignored files and the trust note, and saves nothing until confirm", () => {
    renderModal();
    const file = new File(["zip-bytes"], "api-versioning-policy.zip", { type: "application/zip" });
    fireEvent.change(screen.getByTestId("skill-import-input"), { target: { files: [file] } });

    expect(parseMutate).toHaveBeenCalledWith(file, expect.anything());
    expect(screen.getByText(/Read from api-versioning-policy\/SKILL.md/)).toBeInTheDocument();
    expect(
      within(screen.getByTestId("skill-import-ignored")).getByText(/scripts\/install.sh/),
    ).toBeInTheDocument();
    expect(screen.getByText(/someone else's instructions/)).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("api-versioning-policy");
    expect(createMutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save skill" }));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]![0]).toEqual({
      name: "api-versioning-policy",
      description: PREVIEW.description,
      type: "convention",
      body: PREVIEW.body,
      source: "imported_file",
    });
  });

  it("blocks saving an invalid (non kebab-case) name", () => {
    renderModal();
    fireEvent.change(screen.getByTestId("skill-import-input"), {
      target: { files: [new File(["x"], "a.md")] },
    });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Bad Name" } });
    expect(screen.getByText(/Use lower-case letters/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save skill" })).toBeDisabled();
  });
});
