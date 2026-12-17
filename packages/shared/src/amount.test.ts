import { describe, expect, it } from "vitest";

import { formatKwh, formatToken, parseToken, percentage } from "./amount.js";

describe("base-unit amounts", () => {
  it("parses all seven token decimals", () => {
    expect(parseToken("1.2345678")).toBe(12_345_678n);
    expect(parseToken("2")).toBe(20_000_000n);
  });

  it("rejects excess precision and negative input", () => {
    expect(() => parseToken("0.00000001")).toThrow("7 decimal");
    expect(() => parseToken("-1")).toThrow("non-negative");
  });

  it("formats token and energy values without floating point math", () => {
    expect(formatToken(12_345_678n)).toBe("1.23");
    expect(formatKwh(24_500n)).toBe("24.5");
    expect(percentage(1n, 3n)).toBe(33.33);
  });
});
