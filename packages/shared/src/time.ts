export const DAY_SECONDS = 86_400;
export const WEEK_SECONDS = 604_800;
export const GRACE_SECONDS = 172_800;
export const PUBLIC_CLOSE_DELAY_SECONDS = 14 * DAY_SECONDS;
export const MAX_BACKFILL_SECONDS = 28 * DAY_SECONDS;
/** Lenders may take refunds if a funded loan is not disbursed within this window. */
export const DISBURSE_WINDOW_SECONDS = 7 * DAY_SECONDS;
/** 1970-01-05, the first Monday; contract weeks are aligned to it. */
export const MONDAY_EPOCH = 345_600;

export function assertUtcMidnight(day: number): void {
  if (!Number.isSafeInteger(day) || day < MONDAY_EPOCH || day % DAY_SECONDS !== 0) {
    throw new Error("Day must be a UTC midnight after 1970-01-05");
  }
}

export function weekStart(timestamp: number): number {
  if (!Number.isSafeInteger(timestamp) || timestamp < MONDAY_EPOCH) {
    throw new Error("Timestamp is before the first supported Monday");
  }
  return timestamp - ((timestamp - MONDAY_EPOCH) % WEEK_SECONDS);
}

export function utcDayStart(timestamp: number): number {
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error("Timestamp must be a non-negative safe integer");
  }
  return Math.floor(timestamp / DAY_SECONDS) * DAY_SECONDS;
}

export function daysBetween(firstDay: number, lastDay: number): number[] {
  assertUtcMidnight(firstDay);
  assertUtcMidnight(lastDay);
  const days: number[] = [];
  for (let day = firstDay; day <= lastDay; day += DAY_SECONDS) {
    days.push(day);
  }
  return days;
}

export function weekReadyAt(week: number): number {
  return week + WEEK_SECONDS + GRACE_SECONDS;
}
