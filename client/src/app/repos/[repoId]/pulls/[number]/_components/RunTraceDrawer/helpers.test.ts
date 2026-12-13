import { describe, it, expect } from "vitest";
import { specsMetaProps } from "./helpers";

const fmt = (c: number, t: string) => `${c} docs +${t}`;

describe("specsMetaProps", () => {
  it("is empty for null, undefined and empty meta", () => {
    expect(specsMetaProps(null, fmt)).toEqual({});
    expect(specsMetaProps(undefined, fmt)).toEqual({});
    expect(specsMetaProps([], fmt)).toEqual({});
  });

  it("sums tokens, formats with thousands separators and lists per-doc via/truncated in title", () => {
    const r = specsMetaProps(
      [
        { path: "specs/a.md", tokens: 1000, via: "agent" },
        { path: "docs/b.md", tokens: 500, via: "skill:conv", truncated: true },
      ],
      fmt,
    );
    expect(r.meta).toBe("2 docs +1,500");
    expect(r.title).toBe("specs/a.md: 1,000 (agent)\ndocs/b.md: 500 (skill:conv, truncated)");
  });
});
