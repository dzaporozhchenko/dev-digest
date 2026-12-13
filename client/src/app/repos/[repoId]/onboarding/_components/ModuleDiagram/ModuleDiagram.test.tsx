import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../messages/en/onboarding.json";
import { ModuleDiagram } from "./ModuleDiagram";
import { layoutDiagram } from "./helpers";

afterEach(cleanup);

const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );

describe("layoutDiagram", () => {
  it("is deterministic and drops edges to unknown nodes", () => {
    const nodes = [
      { id: "a", label: "a", files: 1 },
      { id: "b", label: "b", files: 2 },
      { id: "c", label: "c", files: 3 },
    ];
    const edges = [
      { from: "a", to: "b", weight: 1 },
      { from: "a", to: "zzz", weight: 1 },
    ];
    const l1 = layoutDiagram(nodes, edges);
    expect(l1).toEqual(layoutDiagram(nodes, edges));
    expect(l1.nodes).toHaveLength(3);
    expect(l1.edges).toHaveLength(1);
    expect(l1.width).toBeGreaterThan(0);
  });
});

describe("ModuleDiagram", () => {
  it("renders an SVG with node labels", () => {
    const { container } = wrap(
      <ModuleDiagram
        diagram={{
          nodes: [
            { id: "api", label: "api", files: 4 },
            { id: "db", label: "db", files: 2 },
          ],
          edges: [{ from: "api", to: "db", weight: 3 }],
          truncated: false,
        }}
      />,
    );
    expect(container.querySelector("svg")).toBeTruthy();
    expect(screen.getByText("api")).toBeTruthy();
    expect(container.querySelectorAll("line")).toHaveLength(1);
  });

  it("shows the no-graph placeholder when there is no diagram", () => {
    wrap(<ModuleDiagram diagram={null} />);
    expect(screen.getByText("No import graph available")).toBeTruthy();
  });
});
