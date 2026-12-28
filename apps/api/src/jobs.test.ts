import {
  DAY_SECONDS,
  type Loan,
  PUBLIC_CLOSE_DELAY_SECONDS,
  WEEK_SECONDS,
  weekReadyAt,
} from "@solar/shared";
import { expect, it, vi } from "vitest";

import type { StellarService } from "./chain.js";
import type { Database } from "./db.js";
import { Jobs } from "./jobs.js";
import type { ReporterJob, ReporterQueue } from "./queue.js";
import { saveLoan } from "./read-model.js";
import { getLoan } from "./repository.js";
import { describeWithDatabase } from "./testing/database.js";
import { activeLoan, MONDAY } from "./testing/fixtures.js";
import type { DailyVrmReport, VrmClient } from "./vrm.js";

const READINGS = Array<number>(24).fill(100);
const WEEK_DAYS = Array.from({ length: 7 }, (_, index) => MONDAY + index * DAY_SECONDS);
const OVERDUE = MONDAY + WEEK_SECONDS + PUBLIC_CLOSE_DELAY_SECONDS;

/** One loan on VRM site 42, with a queue whose jobs reach the chain when it is processed. */
async function setup(
  db: Database,
  options: {
    now: number;
    vrm: (day: number) => DailyVrmReport["kind"];
    loan?: Partial<Loan>;
    reported?: number[];
    queueWorks?: boolean;
  },
) {
  const { now, vrm, reported = [], queueWorks = true } = options;
  let loan = activeLoan(options.loan);
  await db.transaction((client) => saveLoan(client, loan));
  await db.query("UPDATE loans SET vrm_site_id = '42'");

  const onChain = new Set(reported);
  const waiting: ReporterJob[] = [];
  const jobs: ReporterJob[] = [];
  const queue = {
    enqueue: (_id: string, job: ReporterJob) => {
      waiting.push(job);
      jobs.push(job);
      return Promise.resolve();
    },
    processAll: () => {
      for (const job of queueWorks ? waiting.splice(0) : []) {
        if (job.kind === "report") onChain.add(job.day);
        if (job.kind === "close_week") loan = { ...loan, next_week: job.week + WEEK_SECONDS };
      }
      return Promise.resolve();
    },
  };
  const chain = {
    latestLedgerTime: () => Promise.resolve(now),
    activeLoans: () => Promise.resolve([loan]),
    loan: () => Promise.resolve(loan),
    report: (_id: string, day: number) => Promise.resolve(onChain.has(day) ? {} : null),
  };
  const dailyReport = vi.fn((_site: string, day: number) =>
    Promise.resolve({ kind: vrm(day), readings: READINGS, whTotal: 2400n, latestDataAt: day }),
  );
  const runIndexer = vi.fn(() => Promise.resolve());
  const runner = new Jobs(
    db,
    chain as unknown as StellarService,
    { dailyReport } as unknown as VrmClient,
    queue as unknown as ReporterQueue,
    runIndexer,
  );
  const closed = () => jobs.flatMap((job) => (job.kind === "close_week" ? [job.week] : []));
  const reports = () => jobs.flatMap((job) => (job.kind === "report" ? [job.day] : []));
  const vrmError = async () => (await getLoan(db, "1"))!.vrm_error;
  return { runner, dailyReport, runIndexer, closed, reports, vrmError };
}

describeWithDatabase("Jobs", (db) => {
  it("reports every finished day, closes the week, then indexes", async () => {
    const test = await setup(db(), { now: weekReadyAt(MONDAY), vrm: () => "report" });
    await test.runner.runHourly();
    // Grace adds two days, so the first two days of the following week are due as well.
    expect(test.reports()).toHaveLength(9);
    expect(test.closed()).toEqual([MONDAY]);
    expect(test.runIndexer).toHaveBeenCalledOnce();
    expect(await test.vrmError()).toBeNull();
  });

  it("does not invoice a day whose readings never reached the contract", async () => {
    const test = await setup(db(), {
      now: OVERDUE,
      vrm: () => "report",
      reported: WEEK_DAYS.slice(1),
      queueWorks: false,
    });
    await test.runner.runCloser();
    expect(test.closed()).toEqual([]);
    expect(await test.vrmError()).toContain("1 day(s) of VRM readings are not on-chain");
  });

  it("waits for pending VRM days, then closes the overdue week and says so", async () => {
    const vrm = (day: number) => (day === WEEK_DAYS[3] ? "pending" : "no-data");
    const reported = WEEK_DAYS.filter((day) => day !== WEEK_DAYS[3]);
    const early = await setup(db(), { now: weekReadyAt(MONDAY), vrm, reported });
    await early.runner.runCloser();
    expect(early.closed()).toEqual([]);

    const late = await setup(db(), { now: OVERDUE, vrm, reported });
    await late.runner.runCloser();
    expect(late.closed()[0]).toBe(MONDAY);
    expect(await late.vrmError()).toContain("missing VRM days");
  });

  it("ignores days before activation in the first week", async () => {
    const test = await setup(db(), {
      now: weekReadyAt(MONDAY),
      vrm: () => "pending",
      loan: { first_day: WEEK_DAYS[5]! },
      reported: WEEK_DAYS.slice(5),
    });
    await test.runner.runCloser();
    expect(test.closed()).toEqual([MONDAY]);
  });

  it("catches up on several weeks in one run", async () => {
    const now = weekReadyAt(MONDAY + 2 * WEEK_SECONDS);
    const test = await setup(db(), { now, vrm: () => "no-data" });
    await test.runner.runCloser();
    expect(test.closed()).toEqual([0, 1, 2].map((week) => MONDAY + week * WEEK_SECONDS));
  });

  it("keeps going when VRM fails, and shows the error on the loan", async () => {
    const test = await setup(db(), { now: WEEK_DAYS[2]!, vrm: () => "report" });
    test.dailyReport.mockRejectedValueOnce(new Error("VRM returned HTTP 500"));
    await test.runner.runReporter();
    expect(test.reports()).toEqual([WEEK_DAYS[1]]);
    test.dailyReport.mockRejectedValue(new Error("VRM returned HTTP 500"));
    await test.runner.runReporter();
    expect(await test.vrmError()).toBe("VRM returned HTTP 500");
  });

  it("does nothing for a loan without a VRM site", async () => {
    const test = await setup(db(), { now: OVERDUE, vrm: () => "report" });
    await db().query("UPDATE loans SET vrm_site_id = ''");
    await test.runner.runHourly();
    expect(test.dailyReport).not.toHaveBeenCalled();
    expect(test.closed()).toEqual([]);
  });
});
