import { describe, it, expect } from "vitest";
import type { DownstreamImpact } from "@devdigest/shared";
import { edgePath, layoutGraph, truncateLabel } from "./helpers";
import { MAX_CALLER_NODES, MAX_ENDPOINT_NODES } from "./constants";

const item = (callers: number, endpoints: string[]): DownstreamImpact => ({
  symbol: "helper",
  callers: Array.from({ length: callers }, (_, i) => ({ name: `fn${i}`, file: `src/f${i}.ts`, line: i + 1 })),
  endpoints_affected: endpoints,
  crons_affected: [],
});

describe("layoutGraph", () => {
  it("lays out symbol → callers → endpoints with caller→endpoint edges from caller_facts", () => {
    const g = layoutGraph(item(2, ["GET /a", "GET /b"]), {
      "src/f0.ts": { endpoints: ["GET /a"], crons: [] },
      "src/f1.ts": { endpoints: ["GET /a", "GET /b"], crons: [] },
    });
    expect(g.nodes.filter((n) => n.kind === "symbol")).toHaveLength(1);
    expect(g.nodes.filter((n) => n.kind === "caller")).toHaveLength(2);
    expect(g.nodes.filter((n) => n.kind === "endpoint")).toHaveLength(2);
    expect(g.edges.filter((e) => !e.secondary)).toHaveLength(2);
    expect(g.edges.filter((e) => e.secondary)).toHaveLength(3);
  });

  it("caps nodes and adds a +N node per column", () => {
    const eps = Array.from({ length: MAX_ENDPOINT_NODES + 3 }, (_, i) => `GET /e${i}`);
    const g = layoutGraph(item(MAX_CALLER_NODES + 2, eps), {});
    const more = g.nodes.filter((n) => n.kind === "more");
    expect(more.map((n) => n.count).sort()).toEqual([2, 3]);
    expect(g.nodes.filter((n) => n.kind === "caller")).toHaveLength(MAX_CALLER_NODES);
  });

  it("handles a symbol with no callers (root only)", () => {
    const g = layoutGraph(item(0, []), {});
    expect(g.nodes).toHaveLength(1);
    expect(g.edges).toHaveLength(0);
  });

  it("ignores facts whose endpoint is not drawn", () => {
    const g = layoutGraph(item(1, ["GET /a"]), { "src/f0.ts": { endpoints: ["GET /zzz"], crons: [] } });
    expect(g.edges.filter((e) => e.secondary)).toHaveLength(0);
  });
});

describe("helpers", () => {
  it("truncates long labels", () => {
    expect(truncateLabel("short")).toBe("short");
    expect(truncateLabel("x".repeat(40)).length).toBe(16);
  });
  it("builds a bezier path between node edges", () => {
    const g = layoutGraph(item(1, []), {});
    expect(edgePath(g.edges[0]!.from, g.edges[0]!.to)).toMatch(/^M[\d.]+,[\d.]+ C/);
  });
});
