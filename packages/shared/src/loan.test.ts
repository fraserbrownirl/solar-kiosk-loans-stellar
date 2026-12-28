import { describe, expect, it } from "vitest";

import { fundingOpen, refundAvailable } from "./loan.js";
import { DISBURSE_WINDOW_SECONDS } from "./time.js";

const base = { funding_deadline: 1_000, funded_at: 2_000 };

describe("refundAvailable", () => {
  it("opens the second after the funding deadline", () => {
    expect(refundAvailable({ ...base, phase: "Funding" }, 1_000)).toBe(false);
    expect(refundAvailable({ ...base, phase: "Funding" }, 1_001)).toBe(true);
  });

  it("opens when a funded loan misses its disbursement window", () => {
    const deadline = base.funded_at + DISBURSE_WINDOW_SECONDS;
    expect(refundAvailable({ ...base, phase: "Funded" }, deadline)).toBe(false);
    expect(refundAvailable({ ...base, phase: "Funded" }, deadline + 1)).toBe(true);
  });

  it("stays open while refunding and closed once funds leave escrow", () => {
    expect(refundAvailable({ ...base, phase: "Refunding" }, 0)).toBe(true);
    for (const phase of ["Disbursed", "Active", "Repaid"] as const) {
      expect(refundAvailable({ ...base, phase }, Number.MAX_SAFE_INTEGER)).toBe(false);
    }
  });
});

describe("fundingOpen", () => {
  it("matches the contract's inclusive deadline", () => {
    expect(fundingOpen({ ...base, phase: "Funding" }, 1_000)).toBe(true);
    expect(fundingOpen({ ...base, phase: "Funding" }, 1_001)).toBe(false);
    expect(fundingOpen({ ...base, phase: "Funded" }, 0)).toBe(false);
  });
});
