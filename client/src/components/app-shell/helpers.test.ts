import { describe, expect, it } from "vitest";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor", () => {
  it("maps the repo onboarding tour to onboarding-tour", () => {
    expect(activeKeyFor("/repos/x/onboarding")).toBe("onboarding-tour");
    expect(activeKeyFor("/repos/x/onboarding/")).toBe("onboarding-tour");
  });

  it("does not map the first-run wizard to the tour item", () => {
    expect(activeKeyFor("/onboarding")).not.toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding/step-2")).not.toBe("onboarding-tour");
  });

  it("keeps existing mappings", () => {
    expect(activeKeyFor("/repos/x/conventions")).toBe("conventions");
    expect(activeKeyFor("/repos/x/context")).toBe("context");
    expect(activeKeyFor("/settings/api-keys")).toBe("settings");
  });
});
