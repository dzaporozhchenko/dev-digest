import { describe, it, expect } from "vitest";
import type { EvalConfigSnapshot, EvalRunSummary } from "@devdigest/shared";
import { canCompare, configChanges, delta, lineDiff, tone } from "./helpers";

describe("lineDiff", () => {
  it("marks removed lines del and added lines add, keeping common lines", () => {
    // one line replaced in the middle
    expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual([
      { type: "same", text: "a" },
      { type: "del", text: "b" },
      { type: "add", text: "x" },
      { type: "same", text: "c" },
    ]);
  });

  it("returns only same lines for equal input", () => {
    // equal prompts produce no add/del
    expect(lineDiff("a\nb", "a\nb").every((l) => l.type === "same")).toBe(true);
  });
});

describe("delta / tone", () => {
  it("yields no delta when either side is unavailable", () => {
    // null on either side → null
    expect(delta(null, 0.5)).toBeNull();
    expect(delta(0.5, null)).toBeNull();
  });

  it("treats higher cost as bad and higher recall as good", () => {
    // direction depends on higherIsBetter
    expect(tone(0.1, true)).toBe("good");
    expect(tone(0.1, false)).toBe("bad");
    expect(tone(null, true)).toBe("flat");
  });
});

describe("canCompare", () => {
  const run = (status: EvalRunSummary["status"]) => ({ status }) as EvalRunSummary;
  it("is true only for exactly two done/partial runs", () => {
    // 0/1/3 selections and a failed run are rejected
    expect(canCompare([])).toBe(false);
    expect(canCompare([run("done")])).toBe(false);
    expect(canCompare([run("done"), run("partial")])).toBe(true);
    expect(canCompare([run("done"), run("failed")])).toBe(false);
    expect(canCompare([run("done"), run("done"), run("done")])).toBe(false);
  });
});

describe("configChanges", () => {
  const base = {
    provider: "openai",
    model: "m1",
    system_prompt: "p",
    strategy: "single",
    skills: [{ id: "s1", version: 1 }],
  } as unknown as EvalConfigSnapshot;
  it("lists model and skill-version changes only", () => {
    // identical → empty; model and skill version flagged
    expect(configChanges(base, base)).toEqual([]);
    const next = { ...base, model: "m2", skills: [{ id: "s1", version: 2 }] };
    expect(configChanges(base, next).map((c) => c.field)).toEqual(["model", "skills"]);
  });
});
