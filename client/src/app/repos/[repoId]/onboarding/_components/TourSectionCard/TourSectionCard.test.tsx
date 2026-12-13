import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TourSectionCard } from "./TourSectionCard";

afterEach(cleanup);

describe("TourSectionCard", () => {
  it("is expanded by default and toggles via an accessible button", () => {
    const { container } = render(
      <TourSectionCard kind="how_to_run" title="How to run">
        <p>content</p>
      </TourSectionCard>,
    );
    expect(container.querySelector("section#how_to_run")).toBeTruthy();
    const btn = screen.getByRole("button", { name: /how to run/i });
    expect(btn.getAttribute("type")).toBe("button");
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("content")).toBeTruthy();
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("content")).toBeNull();
  });
});
