import { describe, it, expect } from "vitest";
import { resolveRef } from "./brief-refs";

describe("resolveRef", () => {
  it("AC-13: prefers the longest known path", () => {
    expect(resolveRef("a:12:3", ["a", "a:12"])).toEqual({ file: "a:12", line: 3 });
    expect(resolveRef("a:12:3", ["a:12"])).toEqual({ file: "a:12", line: 3 });
  });
  it("parses ranges, bare paths and unknown files", () => {
    expect(resolveRef("src/x.ts:5-9", ["src/x.ts"])).toEqual({ file: "src/x.ts", line: 5 });
    expect(resolveRef("src/x.ts", ["src/x.ts"])).toEqual({ file: "src/x.ts", line: null });
    expect(resolveRef("nope.ts:1", ["src/x.ts"])).toBeNull();
  });
});
