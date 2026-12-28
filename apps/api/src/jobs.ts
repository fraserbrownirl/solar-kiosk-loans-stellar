import type { Loan } from "@solar/shared";

import type { StellarService } from "./chain.js";
import type { Database } from "./db.js";
import { errorMessage } from "./errors.js";
import type { ReporterQueue } from "./queue.js";
import { billableDays, type DayState, missingReportDays, weekCanClose } from "./reporting.js";
import type { VrmClient } from "./vrm.js";

/** Bounds one run; the next hourly run continues where this one stopped. */
const MAX_WEEKS_PER_RUN = 52;

/** Turns VRM readings into daily reports and closes weeks once every day is accounted for. */
export class Jobs {
  constructor(
    private readonly db: Database,
    private readonly chain: StellarService,
    private readonly vrm: VrmClient,
    private readonly queue: ReporterQueue,
    private readonly runIndexer: () => Promise<unknown>,
  ) {}

  async runHourly(): Promise<void> {
    await this.runReporter();
    // Reports must be on-chain before the closer looks, or their week waits another hour.
    await this.queue.processAll();
    await this.runCloser();
    await this.runIndexer();
  }

  async runReporter(): Promise<void> {
    const ledgerTime = await this.chain.latestLedgerTime();
    for (const loan of await this.chain.activeLoans()) {
      const siteId = await this.vrmSite(loan.id);
      if (!siteId) continue;
      const stored = await this.db.query("SELECT day FROM reports WHERE id = $1", [loan.id]);
      const existing = new Set(stored.rows.map((row) => Number(row.day)));
      for (const day of missingReportDays(loan, existing, ledgerTime)) {
        if (await this.chain.report(loan.id, day)) continue;
        try {
          const report = await this.vrm.dailyReport(siteId, day, ledgerTime);
          await this.updateVrmStatus(loan.id, report.latestDataAt, null);
          if (report.kind === "report") {
            await this.queue.enqueue(loan.id, { kind: "report", day, readings: report.readings });
          }
        } catch (error) {
          await this.updateVrmStatus(loan.id, null, errorMessage(error));
        }
      }
    }
  }

  async runCloser(): Promise<void> {
    const ledgerTime = await this.chain.latestLedgerTime();
    for (const loan of await this.chain.activeLoans()) {
      const siteId = await this.vrmSite(loan.id);
      if (!siteId) continue;
      let current = loan;
      for (let count = 0; count < MAX_WEEKS_PER_RUN; count += 1) {
        if (!(await this.closeNextWeek(current, siteId, ledgerTime))) break;
        const advanced = await this.chain.loan(current.id);
        if (advanced.next_week === current.next_week) break;
        current = advanced;
      }
    }
  }

  /** Returns whether a close was submitted. */
  private async closeNextWeek(loan: Loan, siteId: string, ledgerTime: number): Promise<boolean> {
    // Skip the VRM calls while the week is still inside its grace period.
    if (!weekCanClose(loan, ledgerTime, []).close) return false;
    let days: DayState[];
    try {
      days = await this.dayStates(loan, siteId, ledgerTime);
    } catch (error) {
      await this.updateVrmStatus(loan.id, null, errorMessage(error));
      return false;
    }
    const { close, overdue } = weekCanClose(loan, ledgerTime, days);
    if (!close) {
      const unreported = days.filter((state) => state === "unreported").length;
      if (unreported) {
        await this.updateVrmStatus(
          loan.id,
          null,
          `Invoicing is on hold: ${unreported} day(s) of VRM readings are not on-chain yet`,
        );
      }
      return false;
    }
    if (overdue && days.includes("pending")) {
      await this.updateVrmStatus(loan.id, null, "Week closed with missing VRM days after 14 days");
    }
    await this.queue.enqueue(loan.id, { kind: "close_week", week: loan.next_week });
    await this.queue.processAll();
    return true;
  }

  private async dayStates(loan: Loan, siteId: string, ledgerTime: number): Promise<DayState[]> {
    const states: DayState[] = [];
    for (const day of billableDays(loan)) {
      if (await this.chain.report(loan.id, day)) {
        states.push("report");
        continue;
      }
      const { kind } = await this.vrm.dailyReport(siteId, day, ledgerTime);
      states.push(kind === "report" ? "unreported" : kind);
    }
    return states;
  }

  private async vrmSite(loanId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ vrm_site_id: string }>(
      "SELECT vrm_site_id FROM loans WHERE id = $1",
      [loanId],
    );
    return rows[0]?.vrm_site_id || null;
  }

  /** Keeps the last known data time when a check learns nothing new. */
  private async updateVrmStatus(
    id: string,
    latestDataAt: number | null,
    error: string | null,
  ): Promise<void> {
    await this.db.query(
      `UPDATE loans SET last_vrm_data_at = COALESCE($2, last_vrm_data_at), vrm_error = $3
       WHERE id = $1`,
      [id, latestDataAt, error],
    );
  }
}
