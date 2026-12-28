import { DAY_SECONDS, weekReadyAt, weekStart } from "@solar/shared";
import { describe, expect, it } from "vitest";

import { mapConcurrent, missingReportDays, serialQueue, weekCanClose } from "./reporting.js";

const FIRST_DAY = 1_758_153_600;
const NOW = 1_760_000_000;

describe("reporter scheduling", () => {
  it("skips reported and invoiced days and uses ledger time", () => {
    const days = missingReportDays(
      { first_day: FIRST_DAY, next_week: weekStart(FIRST_DAY), phase: "Active" },
      new Set([FIRST_DAY]),
      NOW,
    );
    expect(days).not.toContain(FIRST_DAY);
    expect(days.at(-1)).toBe(1_759_881_600);
  });

  it("returns no days outside the active phase", () => {
    expect(
      missingReportDays({ first_day: FIRST_DAY, next_week: 0, phase: "Repaid" }, new Set(), NOW),
    ).toEqual([]);
  });

  it("waits for the grace period and unresolved VRM data", () => {
    const loan = { next_week: weekStart(FIRST_DAY), phase: "Active" as const };
    expect(weekCanClose(loan, weekReadyAt(loan.next_week) - 1, [])).toEqual({
      close: false,
      overdue: false,
    });
    expect(weekCanClose(loan, weekReadyAt(loan.next_week), ["report", "pending"])).toEqual({
      close: false,
      overdue: false,
    });
    expect(weekCanClose(loan, weekReadyAt(loan.next_week), ["report", "no-data"])).toEqual({
      close: true,
      overdue: false,
    });
  });

  it("closes an overdue week with missing days flagged", () => {
    const nextWeek = weekStart(FIRST_DAY);
    const result = weekCanClose(
      { next_week: nextWeek, phase: "Active" },
      nextWeek + 604_800 + 14 * DAY_SECONDS,
      ["pending"],
    );
    expect(result).toEqual({ close: true, overdue: true });
  });
});

describe("bounded RPC fan-out", () => {
  it("preserves results and never exceeds the concurrency limit", async () => {
    let active = 0;
    let peak = 0;
    const results = await mapConcurrent([1, 2, 3, 4, 5], 2, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return value * 2;
    });
    expect(results).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
  });
});

describe("serial reporter queue", () => {
  it("runs every task in order", async () => {
    const order: number[] = [];
    const results = await serialQueue([
      async () => {
        order.push(1);
        return "first";
      },
      async () => {
        order.push(2);
        return "second";
      },
    ]);
    expect(order).toEqual([1, 2]);
    expect(results).toEqual(["first", "second"]);
  });
});
