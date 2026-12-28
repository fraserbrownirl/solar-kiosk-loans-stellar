import {
  DAY_SECONDS,
  daysBetween,
  type Loan,
  PUBLIC_CLOSE_DELAY_SECONDS,
  utcDayStart,
  WEEK_SECONDS,
  weekReadyAt,
  weekStart,
} from "@solar/shared";

/**
 * How far one day of a week has got.
 * - `report`: on-chain, so it will be billed
 * - `unreported`: VRM has readings that are not on-chain yet
 * - `no-data`: the day is over and VRM recorded nothing
 * - `pending`: VRM may still receive data for the day
 */
export type DayState = "report" | "unreported" | "no-data" | "pending";

type Billing = Pick<Loan, "phase" | "first_day" | "next_week" | "total_invoiced" | "total_owed">;

/** Billing ends once invoices reach the total owed, even while the last ones are unpaid. */
function isBilling(loan: Billing): boolean {
  return loan.phase === "Active" && BigInt(loan.total_invoiced) < BigInt(loan.total_owed);
}

/** Finished, unbilled days that the read model has no report for. */
export function missingReportDays(
  loan: Billing,
  existingDays: ReadonlySet<number>,
  ledgerTime: number,
): number[] {
  if (!isBilling(loan)) return [];
  const yesterday = utcDayStart(ledgerTime) - DAY_SECONDS;
  if (yesterday < loan.first_day) return [];
  return daysBetween(loan.first_day, yesterday).filter(
    (day) => !existingDays.has(day) && weekStart(day) >= loan.next_week,
  );
}

/** The days of the loan's next week that can be billed. The first week may start mid-week. */
export function billableDays(loan: Pick<Loan, "first_day" | "next_week">): number[] {
  const lastDay = loan.next_week + WEEK_SECONDS - DAY_SECONDS;
  return daysBetween(Math.max(loan.next_week, loan.first_day), lastDay);
}

/**
 * Decides whether the backend may invoice the loan's next week. Closing is irreversible and bills
 * missing days as zero, so a day whose readings exist but are not on-chain always blocks it.
 * Days with no VRM answer stop blocking once the week is overdue.
 */
export function weekCanClose(
  loan: Billing,
  ledgerTime: number,
  days: readonly DayState[],
): { close: boolean; overdue: boolean } {
  if (!isBilling(loan) || ledgerTime < weekReadyAt(loan.next_week)) {
    return { close: false, overdue: false };
  }
  const overdue = ledgerTime >= loan.next_week + WEEK_SECONDS + PUBLIC_CLOSE_DELAY_SECONDS;
  const waiting = days.includes("unreported") || (days.includes("pending") && !overdue);
  return { close: !waiting, overdue };
}
