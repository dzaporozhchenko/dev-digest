import { describe, it, expect } from "vitest";
import type { ContextDoc } from "@devdigest/shared";
import { groupByType, usageOf } from "./helpers";

const d = (path: string, type: ContextDoc["type"]): ContextDoc => ({
  path, name: path, dir: "", type, size: 1, tokens: 1,
});

describe("ProjectContextView helpers", () => {
  it("groupByType orders specs, docs, insights, other and drops empty groups", () => {
    const g = groupByType([d("o.md", "other"), d("i.md", "insights"), d("s1.md", "specs"), d("s2.md", "specs")]);
    expect(g.map((x) => [x.type, x.docs.map((y) => y.path)])).toEqual([
      ["specs", ["s1.md", "s2.md"]],
      ["insights", ["i.md"]],
      ["other", ["o.md"]],
    ]);
    expect(groupByType([])).toEqual([]);
  });

  it("usageOf returns names of agents and skills that attach the path, tolerating missing context_docs", () => {
    const agents = [
      { name: "A1", context_docs: ["x.md", "y.md"] },
      { name: "A2", context_docs: ["y.md"] },
      { name: "A3" },
    ];
    const skills = [{ name: "S1", context_docs: ["x.md"] }, { name: "S2", context_docs: [] }];
    expect(usageOf("x.md", agents, skills)).toEqual({ agents: ["A1"], skills: ["S1"] });
    expect(usageOf("y.md", agents, skills)).toEqual({ agents: ["A1", "A2"], skills: [] });
    expect(usageOf("none.md", agents, skills)).toEqual({ agents: [], skills: [] });
  });
});
