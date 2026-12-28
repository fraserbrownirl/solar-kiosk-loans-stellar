import { DAY_SECONDS, daysBetween, WEEK_SECONDS, type Loan, weekStart } from "@solar/shared";
import { Address, rpc, xdr } from "@stellar/stellar-sdk";

import { StellarService, u64 } from "./chain.js";
import type { Database } from "./db.js";
import type { Indexer } from "./indexer.js";
import { missingReportDays, weekCanClose } from "./reporting.js";
import type { ReporterQueue } from "./queue.js";
import type { VrmClient } from "./vrm.js";

const THIRTY_DAYS_IN_LEDGERS = 518_400;

export class Jobs {
  constructor(
    private readonly db: Database,
    private readonly chain: StellarService,
    private readonly vrm: VrmClient,
    private readonly queue: ReporterQueue,
    private readonly indexer: Indexer,
    private readonly runIndexer: () => Promise<unknown> = () => this.indexer.runOnce(),
  ) {}

  private async activeLoans(): Promise<Loan[]> {
    const ids = await this.chain.loanIds();
    const loans = await Promise.all(ids.map((id) => this.chain.loan(id)));
    return loans.filter((loan) => loan.phase === "Active");
  }

  private async updateVrmStatus(
    id: string,
    latestDataAt: number | null,
    error: string | null,
  ): Promise<void> {
    await this.db.query("UPDATE loans SET last_vrm_data_at = $2, vrm_error = $3 WHERE id = $1", [
      id,
      latestDataAt,
      error,
    ]);
  }

  async runReporter(): Promise<void> {
    const ledgerTime = await this.chain.latestLedgerTime();
    for (const loan of await this.activeLoans()) {
      const metadata = await this.db.query("SELECT vrm_site_id FROM loans WHERE id = $1", [
        loan.id,
      ]);
      const siteId = metadata.rows[0]?.vrm_site_id as string | undefined;
      if (!siteId) continue;
      const stored = await this.db.query("SELECT day FROM reports WHERE id = $1", [loan.id]);
      const existing = new Set(stored.rows.map((row) => Number(row.day)));
      for (const day of missingReportDays(loan, existing, ledgerTime)) {
        if (await this.chain.report(loan.id, day)) continue;
        try {
          const report = await this.vrm.dailyReport(siteId, day, ledgerTime);
          await this.updateVrmStatus(loan.id, report.latestDataAt, null);
          if (report.kind === "report") {
            await this.queue.enqueue("report", loan.id, { day, readings: report.readings });
            existing.add(day);
          }
        } catch (error) {
          await this.updateVrmStatus(
            loan.id,
            null,
            error instanceof Error ? error.message : String(error),
          );
        }
      }
    }
  }

  async runCloser(): Promise<void> {
    const ledgerTime = await this.chain.latestLedgerTime();
    for (const loan of await this.activeLoans()) {
      const metadata = await this.db.query("SELECT vrm_site_id FROM loans WHERE id = $1", [
        loan.id,
      ]);
      const siteId = metadata.rows[0]?.vrm_site_id as string | undefined;
      if (!siteId) continue;
      let current = loan;
      for (let count = 0; count < 52; count += 1) {
        const states: Array<"report" | "no-data" | "pending"> = [];
        try {
          for (const day of daysBetween(current.next_week, current.next_week + 6 * DAY_SECONDS)) {
            if (await this.chain.report(current.id, day)) {
              states.push("report");
              continue;
            }
            const report = await this.vrm.dailyReport(siteId, day, ledgerTime);
            states.push(report.kind);
          }
        } catch (error) {
          await this.updateVrmStatus(
            current.id,
            null,
            error instanceof Error ? error.message : String(error),
          );
          break;
        }
        const decision = weekCanClose(current, ledgerTime, states);
        if (!decision.close) break;
        await this.queue.enqueue("close_week", current.id, { week: current.next_week });
        if (decision.overdue) {
          await this.updateVrmStatus(
            current.id,
            null,
            "Week closed with missing VRM days after 14 days",
          );
        }
        await this.queue.processAll();
        await this.runIndexer();
        const advanced = await this.chain.loan(current.id);
        if (advanced.next_week === current.next_week) break;
        current = advanced;
      }
    }
  }

  private dataKey(name: string, parts: xdr.ScVal[] = []): xdr.ScVal {
    return parts.length
      ? xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...parts])
      : xdr.ScVal.scvSymbol(name);
  }

  private async needsBump(key: xdr.ScVal, durability: rpc.Durability): Promise<boolean> {
    try {
      const [entry, latest] = await Promise.all([
        this.chain.rpc.getContractData(this.chain.config.contractId, key, durability),
        this.chain.rpc.getLatestLedger(),
      ]);
      return Number(entry.liveUntilLedgerSeq ?? 0) - latest.sequence < THIRTY_DAYS_IN_LEDGERS;
    } catch {
      return true;
    }
  }

  async runStorageKeeper(): Promise<void> {
    const instanceNeedsBump = await this.needsBump(
      xdr.ScVal.scvSymbol("LoanCount"),
      "instance" as rpc.Durability,
    );
    const ids = await this.chain.loanIds();
    for (const id of ids) {
      const loan = await this.chain.loan(id);
      if (loan.phase === "Repaid" && loan.total_claimed === loan.total_paid && !instanceNeedsBump)
        continue;
      let baseNeedsBump = instanceNeedsBump;
      for (const key of [
        this.dataKey("Loan", [u64(id)]),
        this.dataKey("Lenders", [u64(id)]),
        this.dataKey("OpenWeeks", [u64(id)]),
      ]) {
        baseNeedsBump = baseNeedsBump || (await this.needsBump(key, rpc.Durability.Persistent));
      }
      if (baseNeedsBump) await this.queue.enqueue("bump", id, { lenders: [], weeks: [], days: [] });

      const lenders: string[] = [];
      for (const lender of await this.chain.lenders(id)) {
        const key = this.dataKey("Position", [u64(id), new Address(lender).toScVal()]);
        if (await this.needsBump(key, rpc.Durability.Persistent)) lenders.push(lender);
      }
      const weeks: number[] = [];
      const days: number[] = [];
      if (loan.first_day) {
        const today = Math.floor((await this.chain.latestLedgerTime()) / DAY_SECONDS) * DAY_SECONDS;
        for (const day of daysBetween(loan.first_day, today)) {
          if (!(await this.chain.report(id, day))) continue;
          const key = this.dataKey("Report", [u64(id), u64(day)]);
          if (await this.needsBump(key, rpc.Durability.Persistent)) days.push(day);
        }
        for (let week = weekStart(loan.first_day); week < loan.next_week; week += WEEK_SECONDS) {
          if (!(await this.chain.week(id, week))) continue;
          const key = this.dataKey("Week", [u64(id), u64(week)]);
          if (await this.needsBump(key, rpc.Durability.Persistent)) weeks.push(week);
        }
      }
      const batches: Array<{ lenders: string[]; weeks: number[]; days: number[] }> = [];
      let batch = { lenders: [] as string[], weeks: [] as number[], days: [] as number[] };
      const append = (kind: "lenders" | "weeks" | "days", value: string | number) => {
        if (batch.lenders.length + batch.weeks.length + batch.days.length === 100) {
          batches.push(batch);
          batch = { lenders: [], weeks: [], days: [] };
        }
        if (kind === "lenders") batch.lenders.push(String(value));
        else if (kind === "weeks") batch.weeks.push(Number(value));
        else batch.days.push(Number(value));
      };
      lenders.forEach((value) => append("lenders", value));
      weeks.forEach((value) => append("weeks", value));
      days.forEach((value) => append("days", value));
      if (batch.lenders.length || batch.weeks.length || batch.days.length) batches.push(batch);
      for (const values of batches) await this.queue.enqueue("bump", id, values);
    }
  }

  async runHourly(): Promise<void> {
    await this.runReporter();
    await this.runCloser();
    await this.queue.processAll();
    await this.runIndexer();
  }
}
