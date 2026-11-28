import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Convention } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";
import skillsMessages from "../../../../../../../messages/en/skills.json";
import { ToastProvider } from "@/lib/toast";
import { buildSkillBody, defaultSkillName } from "./helpers";

const conv = (id: string, rule: string, path = "src/api/users.ts"): Convention => ({
  id,
  rule,
  evidence_path: path,
  evidence_snippet: "const user = await db.users.find(id);",
  confidence: 0.9,
  accepted: true,
  status: "accepted",
  evidence_line_start: 4,
  evidence_line_end: 6,
  created_at: "2026-11-28T10:00:00.000Z",
});

const ACCEPTED = [conv("c1", "Use async/await"), conv("c2", "Redis goes through the singleton", "src/lib/redis.ts")];

const createMutate = vi.fn();
let skillNames: string[] = [];

vi.mock("@/lib/hooks", () => ({
  useSkills: () => ({ data: skillNames.map((name) => ({ name })) }),
  useCreateConventionSkill: () => ({ mutate: createMutate, isPending: false, isError: false }),
}));

import { ConventionSkillModal } from "./ConventionSkillModal";

function renderModal(onClose = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages, skills: skillsMessages }}>
      <ToastProvider>
        <ConventionSkillModal
          repoId="repo-1"
          repoName="payments-api"
          repoFullName="acme/payments-api"
          accepted={ACCEPTED}
          onClose={onClose}
        />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
  return { onClose };
}

beforeEach(() => {
  createMutate.mockClear();
  skillNames = [];
});
afterEach(cleanup);

describe("ConventionSkillModal", () => {
  it("builds the draft from the ticked conventions and saves the edited name, description and body", () => {
    renderModal();
    // Untick the second convention: it must not reach the skill.
    const pick = screen.getByTestId("convention-skill-pick");
    fireEvent.click(within(pick).getAllByRole("checkbox")[1]!);
    expect(screen.getByText("1 convention selected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByLabelText("Name")).toHaveValue("repo-conventions");
    // Type is fixed to `convention` — no picker.
    expect(screen.queryByText("Type")).not.toBeInTheDocument();
    const body = screen.getAllByRole("textbox").at(-1)!;
    expect((body as HTMLTextAreaElement).value).toContain("- Use async/await");
    expect((body as HTMLTextAreaElement).value).not.toContain("Redis");

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "payments-house-rules" } });
    fireEvent.change(body, { target: { value: "# Rules\n\n- Always await." } });
    fireEvent.click(screen.getByRole("button", { name: "Save skill" }));

    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]![0]).toEqual({
      name: "payments-house-rules",
      description: expect.stringContaining("acme/payments-api"),
      body: "# Rules\n\n- Always await.",
      convention_ids: ["c1"],
    });
  });

  it("Cancel closes without saving", () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(createMutate).not.toHaveBeenCalled();
  });

  it("cannot continue with nothing selected", () => {
    renderModal();
    for (const box of within(screen.getByTestId("convention-skill-pick")).getAllByRole("checkbox")) {
      fireEvent.click(box);
    }
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });
});

describe("skill draft helpers", () => {
  it("suggests a free name so a second skill does not collide", () => {
    expect(defaultSkillName("payments-api", new Set())).toBe("repo-conventions");
    expect(defaultSkillName("payments-api", new Set(["repo-conventions"]))).toBe("payments-api-conventions");
    expect(
      defaultSkillName("Payments API", new Set(["repo-conventions", "payments-api-conventions"])),
    ).toBe("payments-api-conventions-2");
  });

  it("renders one bullet per rule with its evidence", () => {
    const body = buildSkillBody({ title: "T", intro: "I", evidence: "Evidence" }, ACCEPTED);
    expect(body).toBe(
      "# T\n\nI\n\n- Use async/await\n  Evidence: `src/api/users.ts:4-6`\n- Redis goes through the singleton\n  Evidence: `src/lib/redis.ts:4-6`\n",
    );
  });
});
