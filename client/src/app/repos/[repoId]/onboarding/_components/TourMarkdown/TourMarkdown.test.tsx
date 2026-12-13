import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import messages from "../../../../../../../messages/en/onboarding.json";
import { TourMarkdown } from "./TourMarkdown";

const wrap = (ui: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={{ onboarding: messages }}>
    {ui}
  </NextIntlClientProvider>
);

afterEach(cleanup);

describe("TourMarkdown", () => {
  it("renders no script, img or anchor for hostile markdown", () => {
    const md = [
      "<script>alert(1)</script>",
      '<img src="x" onerror="alert(1)">',
      "![pic](https://evil.example/p.png)",
      "[click](https://evil.example)",
      "**bold** and `code`",
    ].join("\n\n");
    const { container } = render(wrap(<TourMarkdown>{md}</TourMarkdown>));
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("click").tagName).toBe("SPAN");
    expect(screen.getByTestId("tour-md-image").textContent).toBe("[image: pic]");
    expect(container.querySelector("strong")?.textContent).toBe("bold");
  });

  it("renders nothing for empty input", () => {
    const { container } = render(wrap(<TourMarkdown>{null}</TourMarkdown>));
    expect(container.firstChild).toBeNull();
  });
});
