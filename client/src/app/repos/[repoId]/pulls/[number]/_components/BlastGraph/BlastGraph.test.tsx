import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/blast.json";
import { BlastGraph } from "./BlastGraph";

const DOWNSTREAM: DownstreamImpact[] = [
  {
    symbol: "helper",
    callers: [{ name: "handler", file: "src/b.ts", line: 3 }],
    endpoints_affected: ["GET /things"],
    crons_affected: [],
  },
  { symbol: "other", callers: [{ name: "job", file: "src/c.ts", line: 9 }], endpoints_affected: [], crons_affected: [] },
];
const FACTS = { "src/b.ts": { endpoints: ["GET /things"], crons: [] } };
const NONE: DownstreamImpact[] = [{ symbol: "x", callers: [], endpoints_affected: [], crons_affected: [] }];

function renderGraph(d: DownstreamImpact[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <BlastGraph downstream={d} callerFacts={FACTS} />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe("BlastGraph", () => {
  it("renders an accessible SVG with node labels and the legend", () => {
    renderGraph(DOWNSTREAM);
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeTruthy();
    expect(screen.getAllByText("handler").length).toBeGreaterThan(0); // <title> + <text>
    expect(screen.getAllByText("GET /things").length).toBeGreaterThan(0);
    expect(screen.getByText(/changed symbol/)).toBeTruthy();
  });

  it("switches the drawn symbol from the chip row", () => {
    renderGraph(DOWNSTREAM);
    fireEvent.click(screen.getByRole("button", { name: "other" }));
    expect(screen.getAllByText("job").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("handler")).toHaveLength(0);
  });

  it("shows the empty text when nothing has callers", () => {
    renderGraph(NONE);
    expect(screen.getByText("No downstream callers to graph.")).toBeTruthy();
  });
});
