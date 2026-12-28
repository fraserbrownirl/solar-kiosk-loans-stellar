import { address, daysBetween, type Loan, u64, WEEK_SECONDS, weekStart } from "@solar/shared";
import { rpc, xdr } from "@stellar/stellar-sdk";

import type { StellarService } from "./chain.js";
import type { BumpKeys, ReporterQueue } from "./queue.js";

const THIRTY_DAYS_IN_LEDGERS = 518_400;
/** The contract's MAX_BUMP_KEYS. */
const MAX_BUMP_KEYS = 100;

type BumpKey = { lender: string } | { week: number } | { day: number };

/** Encodes a contract `DataKey` variant. */
function dataKey(name: string, ...parts: xdr.ScVal[]): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...parts]);
}

export function batchBumpKeys(keys: readonly BumpKey[]): BumpKeys[] {
  const batches: BumpKeys[] = [];
  for (let start = 0; start < keys.length; start += MAX_BUMP_KEYS) {
    const batch: BumpKeys = { lenders: [], weeks: [], days: [] };
    for (const key of keys.slice(start, start + MAX_BUMP_KEYS)) {
      if ("lender" in key) batch.lenders.push(key.lender);
      else if ("week" in key) batch.weeks.push(key.week);
      else batch.days.push(key.day);
    }
    batches.push(batch);
  }
  return batches;
}

/** Extends contract storage that would otherwise be archived within 30 days. */
export class StorageKeeper {
  constructor(
    private readonly chain: StellarService,
    private readonly queue: ReporterQueue,
  ) {}

  async run(): Promise<void> {
    const ids = await this.chain.loanIds();
    // Every contract call extends the instance, so a single bump is enough.
    if (ids[0] && (await this.expiresSoon(xdr.ScVal.scvLedgerKeyContractInstance()))) {
      await this.bump(ids[0], { lenders: [], weeks: [], days: [] });
    }
    for (const id of ids) {
      const loan = await this.chain.loan(id);
      const settled = loan.phase === "Repaid" && loan.total_claimed === loan.total_paid;
      if (!settled) await this.keepLoan(loan);
    }
  }

  private async keepLoan(loan: Loan): Promise<void> {
    const id = u64(loan.id);
    const keys = await this.expiringKeys(loan);
    for (const batch of batchBumpKeys(keys)) await this.bump(loan.id, batch);
    if (keys.length) return;
    // `bump` always extends these three, so they only need their own call when nothing else does.
    for (const name of ["Loan", "Lenders", "OpenWeeks"]) {
      if (await this.expiresSoon(dataKey(name, id))) {
        await this.bump(loan.id, { lenders: [], weeks: [], days: [] });
        return;
      }
    }
  }

  private async expiringKeys(loan: Loan): Promise<BumpKey[]> {
    const id = u64(loan.id);
    const keys: BumpKey[] = [];
    for (const lender of await this.chain.lenders(loan.id)) {
      if (await this.expiresSoon(dataKey("Position", id, address(lender)))) keys.push({ lender });
    }
    if (!loan.first_day) return keys;
    for (let week = weekStart(loan.first_day); week < loan.next_week; week += WEEK_SECONDS) {
      if (await this.expiresSoon(dataKey("Week", id, u64(week)))) keys.push({ week });
    }
    for (const day of daysBetween(loan.first_day, await this.chain.latestLedgerDay())) {
      // Days without a report have no storage to extend.
      if (!(await this.chain.report(loan.id, day))) continue;
      if (await this.expiresSoon(dataKey("Report", id, u64(day)))) keys.push({ day });
    }
    return keys;
  }

  private async bump(loanId: string, keys: BumpKeys): Promise<void> {
    await this.queue.enqueue(loanId, { kind: "bump", ...keys });
  }

  private async expiresSoon(key: xdr.ScVal): Promise<boolean> {
    const { contractId } = this.chain.config;
    try {
      const [entry, latest] = await Promise.all([
        this.chain.rpc.getContractData(contractId, key, rpc.Durability.Persistent),
        this.chain.rpc.getLatestLedger(),
      ]);
      return Number(entry.liveUntilLedgerSeq ?? 0) - latest.sequence < THIRTY_DAYS_IN_LEDGERS;
    } catch (error) {
      // RPC reports archived entries as missing; bumping restores them. Anything else is an outage.
      if ((error as { code?: number }).code === 404) return true;
      throw error;
    }
  }
}
