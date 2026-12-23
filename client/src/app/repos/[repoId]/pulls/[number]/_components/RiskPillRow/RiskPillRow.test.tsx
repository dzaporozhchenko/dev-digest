import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Risk } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/brief.json";
import { RiskPillRow } from "./RiskPillRow";

afterEach(cleanup);

const risks: Risk[] = [
  { kind: "security", title: "Token leak", explanation: "see `auth()`", severity: "high", file_refs: ["src/a.ts:12", "src/blast.ts"] },
  { kind: "weird", title: "Other thing", explanation: "second", severity: "low", file_refs: [] },
];

function setup(onOpen = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ brief: messages }}>
      <RiskPillRow risks={risks} diffPaths={["src/a.ts"]} onOpen={onOpen} />
    </NextIntlClientProvider>,
  );
  return onOpen;
}

describe("RiskPillRow", () => {
  it("AC-36: pills are buttons with aria-expanded; only one open at a time", () => {
    setup();
    const [a, b] = screen.getAllByRole("button");
    expect(a).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(a!);
    expect(a).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(b!);
    expect(a).toHaveAttribute("aria-expanded", "false");
    expect(b).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("second")).toBeInTheDocument();
  });

  it("AC-39: severity is exposed as accessible text", () => {
    setup();
    expect(screen.getByRole("img", { name: "High severity" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Low severity" })).toBeInTheDocument();
  });

  it("AC-32/33: diff ref opens file+line; blast-only ref is a status, not a link", () => {
    const onOpen = setup();
    fireEvent.click(screen.getAllByRole("button")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "src/a.ts:12" }));
    expect(onOpen).toHaveBeenCalledWith("src/a.ts", 12);
    expect(screen.getByRole("status")).toHaveTextContent("File not in this PR’s diff");
  });

  it("AC-41: explanation renders `code` as <code>", () => {
    setup();
    fireEvent.click(screen.getAllByRole("button")[0]!);
    expect(screen.getByText("auth()").tagName).toBe("CODE");
  });
});
