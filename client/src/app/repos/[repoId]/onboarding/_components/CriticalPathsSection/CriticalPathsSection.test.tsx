import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/onboarding.json";
const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
afterEach(cleanup);
const repo = { fullName: "acme/api", defaultBranch: "main" };
const base = { origin: "facts" as const, placeholder: null };

import { CriticalPathsSection } from "./CriticalPathsSection";

describe("CriticalPathsSection", () => {
  it("links Open to the GitHub blob URL in a new tab", () => {
    wrap(
      <CriticalPathsSection
        reasons={[]}
        repo={repo}
        section={{ kind: "critical_paths", title: "x", ...base, files: [{ path: "src/server.ts", description: "bootstrap", description_source: "facts" }] }}
      />,
    );
    const a = screen.getByRole("link", { name: "Open" });
    expect(a.getAttribute("href")).toBe("https://github.com/acme/api/blob/main/src/server.ts");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toContain("noopener");
  });
});
