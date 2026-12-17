import { describe, expect, it } from "vitest";

import {
  DAY_SECONDS,
  daysBetween,
  utcDayStart,
  weekReadyAt,
  weekStart,
} from "./time.js";

describe("UTC billing time", () => {
  it("uses Monday 00:00 UTC week boundaries", () => {
    expect(weekStart(1_760_000_000)).toBe(1_759_708_800);
  });

  it("handles exact UTC day boundaries", () => {
    expect(utcDayStart(1_760_000_000)).toBe(1_759_968_000);
    expect(daysBetween(1_759_968_000, 1_760_140_800)).toEqual([
      1_759_968_000,
      1_760_054_400,
      1_760_140_800,
    ]);
  });

  it("adds the full 48-hour grace period", () => {
    const week = weekStart(1_760_000_000);
    expect(weekReadyAt(week) - week).toBe(604_800 + 172_800);
  });

  it("rejects misaligned day ranges", () => {
    expect(() => daysBetween(1, 1_760_000_000)).toThrow("UTC midnight");
    expect(DAY_SECONDS).toBe(86_400);
  });
});
