import { describe, it, expect } from "vitest";
import { delta, tone, usd } from "./eval-metrics";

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

describe("usd", () => {
  it("keeps sub-cent costs visible", () => {
    // < $0.01 → 4 decimals; otherwise cents; null → dash
    expect(usd(0.0015)).toBe("$0.0015");
    expect(usd(0.23)).toBe("$0.23");
    expect(usd(0)).toBe("$0.00");
    expect(usd(null)).toBe("—");
  });
});
