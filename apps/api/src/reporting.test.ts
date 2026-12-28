import { DAY_SECONDS, PUBLIC_CLOSE_DELAY_SECONDS, WEEK_SECONDS, weekReadyAt } from "@solar/shared";
import { describe, expect, it } from "vitest";

import { billableDays, missingReportDays, weekCanClose } from "./reporting.js";
import { activeLoan, MONDAY } from "./testing/fixtures.js";

const day = (offset: number) => MONDAY + offset * DAY_SECONDS;

describe("missingReportDays", () => {
  it("lists finished days without a report", () => {
    const now = day(3) + 3_600;
    expect(missingReportDays(activeLoan(), new Set([day(1)]), now)).toEqual([day(0), day(2)]);
  });

  it("leaves out weeks that are already invoiced", () => {
    const loan = activeLoan({ next_week: MONDAY + WEEK_SECONDS });
    expect(missingReportDays(loan, new Set(), day(8))).toEqual([day(7)]);
  });

  it("is empty before the first day ends and outside the active phase", () => {
    expect(missingReportDays(activeLoan(), new Set(), day(1) - 1)).toEqual([]);
    expect(missingReportDays(activeLoan({ phase: "Repaid" }), new Set(), day(9))).toEqual([]);
  });
});

describe("billableDays", () => {
  it("covers Monday to Sunday", () => {
    expect(billableDays(activeLoan())).toEqual([0, 1, 2, 3, 4, 5, 6].map(day));
  });

  it("starts a mid-week activation on its first day", () => {
    expect(billableDays(activeLoan({ first_day: day(4) }))).toEqual([day(4), day(5), day(6)]);
  });
});

describe("weekCanClose", () => {
  const loan = activeLoan();
  const ready = weekReadyAt(MONDAY);
  const overdue = MONDAY + WEEK_SECONDS + PUBLIC_CLOSE_DELAY_SECONDS;

  it("waits for the 48-hour grace period", () => {
    expect(weekCanClose(loan, ready - 1, ["report"]).close).toBe(false);
    expect(weekCanClose(loan, ready, ["report"]).close).toBe(true);
  });

  it("bills days VRM confirms as empty, but waits for days it may still fill", () => {
    expect(weekCanClose(loan, ready, ["report", "no-data"]).close).toBe(true);
    expect(weekCanClose(loan, ready, ["report", "pending"]).close).toBe(false);
  });

  it("stops waiting for VRM once the week is overdue", () => {
    expect(weekCanClose(loan, overdue, ["pending"])).toEqual({ close: true, overdue: true });
  });

  it("never closes over readings that are not on-chain, even when overdue", () => {
    expect(weekCanClose(loan, ready, ["unreported"]).close).toBe(false);
    expect(weekCanClose(loan, overdue, ["unreported"]).close).toBe(false);
  });

  it("stops once the whole loan is invoiced, although it is not paid yet", () => {
    const invoiced = activeLoan({ total_invoiced: loan.total_owed });
    expect(weekCanClose(invoiced, overdue, ["report"]).close).toBe(false);
    expect(missingReportDays(invoiced, new Set(), overdue)).toEqual([]);
  });

  it("only applies to active loans", () => {
    expect(weekCanClose(activeLoan({ phase: "Repaid" }), overdue, []).close).toBe(false);
  });
});
