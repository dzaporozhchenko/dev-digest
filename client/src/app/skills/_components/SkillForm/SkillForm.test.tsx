import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../messages/en/skills.json";
import { SkillForm } from "./SkillForm";

const INITIAL = {
  name: "repo-conventions",
  description: "Flag code that breaks the house rules.",
  type: "convention" as const,
  body: "# House rules\n\n- Use **async/await**",
};

function renderForm(onSubmit = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillForm initial={INITIAL} submitLabel="Save skill" onSubmit={onSubmit} />
    </NextIntlClientProvider>,
  );
  return onSubmit;
}

afterEach(cleanup);

describe("SkillForm", () => {
  it("Preview renders the body as Markdown without submitting the form", () => {
    const onSubmit = renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "House rules" })).toBeInTheDocument();
    expect(screen.getByText("async/await").tagName).toBe("STRONG");

    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByRole("textbox").at(-1)).toHaveValue(INITIAL.body);
  });

  it("the Save button still submits", () => {
    const onSubmit = renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Save skill" }));
    expect(onSubmit).toHaveBeenCalledWith(INITIAL);
  });
});
