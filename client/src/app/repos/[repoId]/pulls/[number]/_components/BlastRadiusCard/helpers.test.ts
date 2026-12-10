import { describe, it, expect } from "vitest";
import type { DownstreamImpact } from "@devdigest/shared";
import { splitDownstream } from "./helpers";

const d = (symbol: string, callers: number): DownstreamImpact => ({
  symbol,
  callers: Array.from({ length: callers }, (_, i) => ({ name: `c${i}`, file: `f${i}.ts`, line: i + 1 })),
  endpoints_affected: [],
  crons_affected: [],
});

describe("splitDownstream", () => {
  it("separates symbols with and without callers, keeping rank order", () => {
    const r = splitDownstream([d("a", 2), d("b", 0), d("c", 1), d("e", 0)]);
    expect(r.withCallers.map((x) => x.symbol)).toEqual(["a", "c"]);
    expect(r.noCallers.map((x) => x.symbol)).toEqual(["b", "e"]);
  });
});
