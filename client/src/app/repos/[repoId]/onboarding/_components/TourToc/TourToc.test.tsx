import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/onboarding.json";
import { TourToc } from "./TourToc";

afterEach(cleanup);

describe("TourToc", () => {
  it("links to each kind anchor and scrolls on click (jsdom without IntersectionObserver)", () => {
    const target = document.createElement("section");
    target.id = "critical_paths";
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);
    render(
      <NextIntlClientProvider locale="en" messages={{ onboarding: messages }}>
        <TourToc
          items={[
            { kind: "architecture_overview", title: "Architecture overview" },
            { kind: "critical_paths", title: "Critical paths" },
          ]}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("navigation", { name: "On this page" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Critical paths" });
    expect(link.getAttribute("href")).toBe("#critical_paths");
    fireEvent.click(link);
    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(link.getAttribute("aria-current")).toBe("location");
    target.remove();
  });
});
