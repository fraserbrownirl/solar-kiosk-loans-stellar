import {
  DAY_SECONDS,
  daysBetween,
  utcDayStart,
  weekReadyAt,
  weekStart,
  type Loan,
} from "@solar/shared";

export function missingReportDays(
  loan: Pick<Loan, "first_day" | "next_week" | "phase">,
  existingDays: ReadonlySet<number>,
  ledgerTime: number,
): number[] {
  if (loan.phase !== "Active" || loan.first_day === 0) return [];
  const yesterday = utcDayStart(ledgerTime) - DAY_SECONDS;
  if (yesterday < loan.first_day) return [];
  return daysBetween(loan.first_day, yesterday).filter(
    (day) => !existingDays.has(day) && weekStart(day) >= loan.next_week,
  );
}

export function weekCanClose(
  loan: Pick<Loan, "next_week" | "phase">,
  ledgerTime: number,
  missingDayStates: Array<"report" | "no-data" | "pending">,
): { close: boolean; overdue: boolean } {
  if (loan.phase !== "Active" || ledgerTime < weekReadyAt(loan.next_week)) {
    return { close: false, overdue: false };
  }
  const weekEnd = loan.next_week + 604_800;
  const overdue = ledgerTime >= weekEnd + 14 * DAY_SECONDS;
  return {
    close: overdue || missingDayStates.every((state) => state !== "pending"),
    overdue,
  };
}

export async function mapConcurrent<T, R>(
  values: T[],
  concurrency: number,
  map: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (next < values.length) {
        const index = next;
        next += 1;
        results[index] = await map(values[index]!);
      }
    }),
  );
  return results;
}

export function serialQueue<T>(tasks: Array<() => Promise<T>>): Promise<T[]> {
  return tasks.reduce<Promise<T[]>>(
    (chain, task) => chain.then(async (results) => [...results, await task()]),
    Promise.resolve([]),
  );
}
