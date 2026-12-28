import { Contract, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { normalizeLoan, u64 } from "./chain.js";
import { Database } from "./db.js";
import { decodeContractEvent, Indexer } from "./indexer.js";

const enabled = Boolean(process.env.TEST_DATABASE_URL);
const db = new Database(
  process.env.TEST_DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar",
);
const contractId = "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF";
const address = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

function event(id: string, name: string, loanId: bigint, data: unknown): rpc.Api.EventResponse {
  return {
    id,
    type: "contract",
    contractId: new Contract(contractId),
    topic: [xdr.ScVal.scvSymbol(name), u64(loanId)],
    value: nativeToScVal(data),
    ledger: 100,
    ledgerClosedAt: "2026-01-01T00:00:00Z",
    transactionIndex: 0,
    operationIndex: 0,
    txHash: id.padEnd(64, "0").slice(0, 64),
  };
}

const loan = {
  terms: {
    principal: 10000000n,
    return_bps: 2500,
    rate_per_kwh: 1000000n,
    funding_deadline: 1767225600n,
    supplier: address,
    operator: address,
    reporter: address,
  },
  manager: address,
  phase: "Funding",
  raised: 0n,
  total_owed: 12500000n,
  first_day: 0n,
  next_week: 0n,
  total_invoiced: 0n,
  total_paid: 0n,
  total_claimed: 0n,
  reward_index: 0n,
  reward_remainder: 0n,
};

const events = [
  event("1", "LoanCreated", 1n, { loan }),
  event("2", "Contributed", 1n, {
    lender: address,
    amount: 10000000n,
    raised: 10000000n,
    contributed: 10000000n,
  }),
  event("3", "Funded", 1n, { raised: 10000000n }),
  event("4", "Activated", 1n, { first_day: 1767225600n, next_week: 1767139200n }),
  event("5", "ReportSubmitted", 1n, {
    day: 1767225600n,
    report: { readings: Array(24).fill(100), wh_total: 2400n, submitted_at: 1767312000n },
  }),
  event("6", "WeekInvoiced", 1n, {
    week: 1767139200n,
    invoice: { wh_total: 2400n, due: 2400000n, paid: 0n },
    next_week: 1767744000n,
    total_invoiced: 2400000n,
  }),
  event("7", "Paid", 1n, {
    operator: address,
    amount: 1000000n,
    total_paid: 1000000n,
    settled: [{ week: 1767139200n, amount: 1000000n, paid: 1000000n }],
  }),
  event("8", "Claimed", 1n, {
    lender: address,
    amount: 900000n,
    claimed: 900000n,
    total_claimed: 900000n,
  }),
];

describe.skipIf(!enabled)("PostgreSQL indexer", () => {
  beforeAll(async () => {
    await db.migrate();
    await db.query(
      "TRUNCATE raw_events, loans, positions, reports, weeks, payments, claims, refunds, challenges, reporter_attempts, reporter_queue, settings CASCADE",
    );
    await db.query("UPDATE indexer_state SET cursor = NULL");
  });

  afterAll(async () => {
    await db.close();
  });

  it("decodes typed contract events", () => {
    const decoded = decodeContractEvent(events[0]!);
    expect(decoded.name).toBe("LoanCreated");
    expect(decoded.loanId).toBe("1");
    expect(decoded.data.loan.terms.principal).toBe(10000000n);
    expect(normalizeLoan("1", decoded.data.loan).terms.principal).toBe("10000000");
  });

  it("is idempotent when the same events are replayed", async () => {
    const indexer = new Indexer(db, {} as never);
    expect(await indexer.processEvents(events, "cursor-1")).toBe(events.length);
    const snapshot = async () => {
      const result = await db.query(
        "SELECT * FROM loans JOIN positions ON positions.id = loans.id JOIN reports ON reports.id = loans.id JOIN weeks ON weeks.id = loans.id JOIN payments ON payments.id = loans.id JOIN claims ON claims.id = loans.id",
      );
      return result.rows;
    };
    const before = await snapshot();
    expect(await indexer.processEvents(events, "cursor-1")).toBe(0);
    expect(await snapshot()).toEqual(before);
    expect((await db.query("SELECT * FROM raw_events")).rowCount).toBe(events.length);
    expect((await db.query("SELECT total_paid, total_claimed FROM loans")).rows[0]).toMatchObject({
      total_paid: "1000000",
      total_claimed: "900000",
    });
  });

  it("does not double-count missed absolute events after a state rebuild", async () => {
    await db.query("DELETE FROM raw_events WHERE id IN ('2', '6', '7', '8')");
    const indexer = new Indexer(db, {} as never);
    expect(await indexer.processEvents(events, "cursor-1")).toBe(4);
    expect(
      (await db.query("SELECT total_invoiced, total_paid, total_claimed FROM loans")).rows[0],
    ).toMatchObject({
      total_invoiced: "2400000",
      total_paid: "1000000",
      total_claimed: "900000",
    });
    expect((await db.query("SELECT contributed, claimed FROM positions")).rows[0]).toMatchObject({
      contributed: "10000000",
      claimed: "900000",
    });
    expect((await db.query("SELECT paid FROM weeks")).rows[0]?.paid).toBe("1000000");
  });

  it("backfills missed history without overwriting snapshot state", async () => {
    const currentState = async () =>
      (
        await db.query(
          `SELECT loans.raised, loans.total_invoiced, loans.total_paid, loans.total_claimed,
        positions.contributed, positions.claimed, weeks.paid
       FROM loans JOIN positions ON positions.id = loans.id JOIN weeks ON weeks.id = loans.id`,
        )
      ).rows[0];
    const before = await currentState();
    await db.query("DELETE FROM raw_events");
    const indexer = new Indexer(db, {} as never);
    expect(await indexer.processEvents(events, "cursor-2", 100)).toBe(events.length);
    expect(await currentState()).toEqual(before);
  });

  it("resumes from the stored cursor", async () => {
    await db.query("UPDATE indexer_state SET cursor = NULL");
    const calls: string[] = [];
    const fakeChain = {
      config: { contractId },
      rpc: {
        getEvents: async (request: { cursor?: string }) => {
          calls.push(request.cursor ?? "start");
          return {
            events: [],
            cursor: request.cursor ? "cursor-3" : "cursor-2",
            latestLedger: 100,
            oldestLedger: 1,
            latestLedgerCloseTime: "",
            oldestLedgerCloseTime: "",
          };
        },
        getHealth: async () => ({ oldestLedger: 1 }),
      },
    };
    const indexer = new Indexer(db, fakeChain as never);
    await indexer.runOnce();
    await indexer.runOnce();
    expect(calls).toEqual(["start", "cursor-2"]);
    expect((await db.query("SELECT cursor FROM indexer_state")).rows[0]?.cursor).toBe("cursor-3");
  });
});
