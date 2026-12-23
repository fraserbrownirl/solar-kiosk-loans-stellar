import { parseToken } from "@solar/shared";
import { describe, expect, it } from "vitest";

import { calculateEnergyInvoice } from "./energy-math.js";

describe("energy invoice calculation", () => {
  const rate = parseToken("0.10");

  it("bills zero production as zero", () => {
    expect(calculateEnergyInvoice(0n, rate)).toEqual({ calculated: 0n, remaining: 0n, due: 0n });
  });

  it("matches the contract integer formula for 40 kWh", () => {
    expect(calculateEnergyInvoice(40_000n, rate).due).toBe(parseToken("4"));
  });

  it("caps the invoice at principal and return still to be billed", () => {
    const result = calculateEnergyInvoice(40_000n, rate, parseToken("5"), parseToken("4"));
    expect(result.calculated).toBe(parseToken("4"));
    expect(result.remaining).toBe(parseToken("1"));
    expect(result.due).toBe(parseToken("1"));
  });

  it("rounds down partial base units", () => {
    expect(calculateEnergyInvoice(999n, 1n).due).toBe(0n);
  });
});
