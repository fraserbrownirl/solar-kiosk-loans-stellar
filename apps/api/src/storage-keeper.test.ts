import { DAY_SECONDS, type Loan, WEEK_SECONDS } from "@solar/shared";
import { scValToNative, type xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import type { StellarService } from "./chain.js";
import type { BumpKeys, ReporterQueue } from "./queue.js";
import { batchBumpKeys, StorageKeeper } from "./storage-keeper.js";
import { activeLoan, CONFIG, MONDAY, WALLET } from "./testing/fixtures.js";

const YEAR = 6_300_000;
const WEEK_AWAY = 120_960;

function keyName(key: xdr.ScVal): string {
  if (key.type === "scvLedgerKeyContractInstance") return "Instance";
  return (scValToNative(key) as unknown[]).map(String).join(":");
}

/** Runs the keeper over one loan; `remaining` gives an entry's ledgers left, or null if archived. */
async function bumpsFor(
  remaining: (key: string) => number | null,
  overrides: Partial<Loan> = {},
): Promise<BumpKeys[]> {
  const bumps: BumpKeys[] = [];
  const chain = {
    config: CONFIG,
    loanIds: () => Promise.resolve(["1"]),
    loan: () => Promise.resolve(activeLoan({ next_week: MONDAY + WEEK_SECONDS, ...overrides })),
    lenders: () => Promise.resolve([WALLET]),
    latestLedgerDay: () => Promise.resolve(MONDAY + 2 * DAY_SECONDS),
    report: (_id: string, day: number) => Promise.resolve(day === MONDAY ? {} : null),
    rpc: {
      getLatestLedger: () => Promise.resolve({ sequence: 1_000 }),
      getContractData: (_contract: string, key: xdr.ScVal, durability: string) => {
        const ledgers = remaining(keyName(key));
        if (durability !== "persistent") return Promise.reject(new Error("Wrong durability"));
        return ledgers === null
          ? Promise.reject(Object.assign(new Error("Not found"), { code: 404 }))
          : Promise.resolve({ liveUntilLedgerSeq: 1_000 + ledgers });
      },
    },
  };
  const queue = {
    enqueue: (_id: string, { lenders, weeks, days }: BumpKeys) => {
      bumps.push({ lenders, weeks, days });
      return Promise.resolve();
    },
  };
  await new StorageKeeper(
    chain as unknown as StellarService,
    queue as unknown as ReporterQueue,
  ).run();
  return bumps;
}

const NOTHING_EXTRA: BumpKeys = { lenders: [], weeks: [], days: [] };

describe("StorageKeeper", () => {
  it("sends nothing while all storage is fresh", async () => {
    expect(await bumpsFor(() => YEAR)).toEqual([]);
  });

  it("extends only the entries that expire soon", async () => {
    const expiring = await bumpsFor((key) => (/Position|Week|Report/.test(key) ? WEEK_AWAY : YEAR));
    // Only Monday has a report; the empty days have no storage to extend.
    expect(expiring).toEqual([{ lenders: [WALLET], weeks: [MONDAY], days: [MONDAY] }]);
  });

  it.each(["Instance", "Loan:1", "Lenders:1", "OpenWeeks:1"])("extends %s", async (name) => {
    expect(await bumpsFor((key) => (key === name ? WEEK_AWAY : YEAR))).toEqual([NOTHING_EXTRA]);
  });

  it("restores archived entries", async () => {
    const bumps = await bumpsFor((key) => (key.startsWith("Position") ? null : YEAR));
    expect(bumps).toEqual([{ lenders: [WALLET], weeks: [], days: [] }]);
  });

  it("leaves settled loans alone, but not repaid loans with unclaimed funds", async () => {
    const expiring = (key: string) => (key === "Instance" ? YEAR : WEEK_AWAY);
    const repaid = { phase: "Repaid", total_paid: "5" } as const;
    expect(await bumpsFor(expiring, { ...repaid, total_claimed: "5" })).toEqual([]);
    expect(await bumpsFor(expiring, { ...repaid, total_claimed: "4" })).toHaveLength(1);
  });

  it("does not mistake an RPC outage for expiry", async () => {
    const outage = () => {
      throw new Error("RPC down");
    };
    await expect(bumpsFor(outage)).rejects.toThrow("RPC down");
  });
});

describe("batchBumpKeys", () => {
  it("respects the contract's limit of 100 keys per call", () => {
    const keys = Array.from({ length: 250 }, (_, day) => ({ day }));
    const batches = batchBumpKeys(keys);
    expect(batches.map((batch) => batch.days.length)).toEqual([100, 100, 50]);
    expect(batches.flatMap((batch) => batch.days)).toEqual(keys.map(({ day }) => day));
  });
});
