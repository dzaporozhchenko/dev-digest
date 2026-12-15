import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { InlineCodeText } from "./InlineCodeText";

afterEach(cleanup);

describe("InlineCodeText", () => {
  it("AC-41: backticks become <code>, markup stays inert text", () => {
    const { container } = render(
      <p>
        <InlineCodeText text={"call `foo()` <img src=x onerror=alert(1)> **bold**"} />
      </p>,
    );
    expect(container.querySelectorAll("code")).toHaveLength(1);
    expect(container.querySelector("code")?.textContent).toBe("foo()");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("strong")).toBeNull();
    expect(container.textContent).toContain("**bold**");
  });
});
