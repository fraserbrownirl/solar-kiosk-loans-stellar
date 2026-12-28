import { i128, u64 } from "@solar/shared";
import { nativeToScVal, type rpc, xdr } from "@stellar/stellar-sdk";
import { expect, it, vi } from "vitest";

import { type LoanSnapshot, StellarService } from "./chain.js";
import type { Database } from "./db.js";
import { decodeContractEvent, Indexer } from "./indexer.js";
import { describeWithDatabase } from "./testing/database.js";
import { activeLoan, CONFIG, MONDAY, testnetEvents, WALLET } from "./testing/fixtures.js";

const events = testnetEvents();
const LATEST_LEDGER = events.at(-1)!.ledger + 10;

/** Cursors look and sort like event IDs, with the ledger in the upper 32 bits. */
const cursorAt = (ledger: number) =>
  `${String(BigInt(ledger) << 32n).padStart(19, "0")}-0000000000`;

const PAGE = 10;

/** An RPC that serves ten events per call, keeps only `retained` events and rejects cursors older than `oldestLedger`. */
function chainWith(
  retained: rpc.Api.EventResponse[],
  options: { snapshots?: LoanSnapshot[]; oldestLedger?: number } = {},
) {
  const { snapshots = [], oldestLedger = 1 } = options;
  type Request = { cursor?: string; startLedger?: number };
  const getEvents = vi.fn((request: Request) => {
    const position = request.cursor ?? cursorAt(request.startLedger ?? 0);
    if (BigInt(position.split("-")[0]!) >> 32n < BigInt(oldestLedger)) {
      const message = `startLedger must be within the ledger range: ${oldestLedger} - ${LATEST_LEDGER}`;
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- as the SDK does
      return Promise.reject({ code: -32600, message });
    }
    const page = retained.filter((event) => event.id > position).slice(0, PAGE);
    const cursor = page.length === PAGE ? page.at(-1)!.id : cursorAt(LATEST_LEDGER);
    return Promise.resolve({ events: page, cursor, latestLedger: LATEST_LEDGER });
  });
  const server = {
    getEvents,
    getHealth: () => Promise.resolve({ oldestLedger, latestLedger: LATEST_LEDGER }),
  };
  const chain = new StellarService(CONFIG, server as unknown as rpc.Server);
  vi.spyOn(chain, "loanIds").mockResolvedValue(snapshots.map(({ loan }) => loan.id));
  vi.spyOn(chain, "admins").mockResolvedValue([WALLET]);
  vi.spyOn(chain, "owner").mockResolvedValue(WALLET);
  vi.spyOn(chain, "loanSnapshot").mockImplementation((id) =>
    Promise.resolve(snapshots.find(({ loan }) => loan.id === id)!),
  );
  return { chain, getEvents };
}

const repaidSnapshot: LoanSnapshot = {
  loan: activeLoan({ id: "10", phase: "Repaid", total_paid: "62500000" }),
  positions: [],
  reports: [
    {
      id: "10",
      day: MONDAY,
      readings: Array<number>(24).fill(1),
      wh_total: "24",
      submitted_at: 1,
      tx_hash: null,
    },
  ],
  weeks: [],
};

/** A synthetic event for transitions that the recorded loans never went through. */
function event(sequence: number, name: string, data: Record<string, unknown>, loanId = "1") {
  return {
    ...events[0]!,
    id: cursorAt(LATEST_LEDGER + sequence),
    ledger: LATEST_LEDGER + sequence,
    topic: [xdr.ScVal.scvSymbol(name), u64(loanId)],
    value: nativeToScVal(data),
  };
}

async function table(db: Database, name: string): Promise<Record<string, unknown>[]> {
  return (await db.query(`SELECT * FROM ${name}`)).rows;
}

describeWithDatabase("Indexer", (db) => {
  it("reproduces two real testnet loans from their events", async () => {
    await new Indexer(db(), chainWith([]).chain).processEvents(events, "cursor");
    const { rows } = await db().query("SELECT * FROM loans ORDER BY id");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: "1", phase: "Funding", raised: "0", funded_at: "0" });
    expect(rows[1]).toMatchObject({
      id: "10",
      phase: "Repaid",
      principal: "50000000",
      total_owed: "62500000",
      total_invoiced: "62500000",
      total_paid: "62500000",
      total_claimed: "62500000",
    });
    expect(Number(rows[1]!.funded_at)).toBeGreaterThan(0);

    const positions = await db().query(
      "SELECT contributed, claimed FROM positions WHERE id = 10 ORDER BY contributed",
    );
    expect(positions.rows).toEqual([
      { contributed: "10000000", claimed: "12500000" },
      { contributed: "20000000", claimed: "25000000" },
      { contributed: "20000000", claimed: "25000000" },
    ]);
    const invoices = await db().query("SELECT sum(due) AS due, sum(paid) AS paid FROM weeks");
    expect(invoices.rows[0]).toEqual({ due: "62500000", paid: "62500000" });
    for (const name of ["reports", "weeks"]) {
      for (const row of await table(db(), name)) expect(row.tx_hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("follows a refund", async () => {
    const indexer = new Indexer(db(), chainWith([]).chain);
    const contribution = {
      lender: WALLET,
      amount: i128(5n),
      raised: i128(5n),
      contributed: i128(5n),
    };
    await indexer.processEvents(
      [
        events[0]!,
        event(1, "Contributed", contribution),
        event(2, "RefundingStarted", {}),
        event(3, "Refunded", { lender: WALLET, amount: i128(5n), raised: i128(0n) }),
      ],
      "cursor",
    );
    expect((await table(db(), "loans"))[0]).toMatchObject({ phase: "Refunding", raised: "0" });
    expect((await table(db(), "positions"))[0]).toMatchObject({ contributed: "0", refunded: true });
    expect((await table(db(), "refunds"))[0]).toMatchObject({ lender: WALLET, amount: "5" });
  });

  it("follows changes of owner and admins, and refuses events it does not know", async () => {
    const indexer = new Indexer(db(), chainWith([]).chain);
    const changes = [
      event(1, "AdminsSet", { admins: [WALLET] }, "0"),
      event(2, "OwnerSet", { owner: WALLET }, "0"),
    ];
    await indexer.processEvents(changes, "cursor");
    expect(await table(db(), "settings")).toHaveLength(2);
    await expect(indexer.processEvents([event(3, "Surprise", {})], "cursor")).rejects.toThrow(
      "Unknown contract event Surprise",
    );
  });

  it("changes nothing when events are delivered twice", async () => {
    const indexer = new Indexer(db(), chainWith([]).chain);
    const tables = ["loans", "positions", "reports", "weeks", "payments", "claims", "raw_events"];
    const state = () => Promise.all(tables.map((name) => table(db(), name)));
    expect(await indexer.processEvents(events, "cursor")).toBe(events.length);
    const before = await state();
    expect(await indexer.processEvents(events, "cursor")).toBe(0);
    expect(await state()).toEqual(before);
  });

  it("rolls the whole page back when one event cannot be applied", async () => {
    const indexer = new Indexer(db(), chainWith([]).chain);
    const broken = { ...events[1]!, topic: [events[1]!.topic[0]!] };
    await expect(indexer.processEvents([events[0]!, broken], "cursor")).rejects.toThrow(
      "Malformed contract event",
    );
    expect(await table(db(), "loans")).toEqual([]);
    expect((await table(db(), "indexer_state"))[0]!.cursor).toBeNull();
  });

  it("starts from contract views when RPC no longer has the events", async () => {
    const { chain } = chainWith([], { snapshots: [repaidSnapshot] });
    expect(await new Indexer(db(), chain).runOnce()).toBe(0);
    expect((await table(db(), "loans"))[0]).toMatchObject({ id: "10", phase: "Repaid" });
    expect(await table(db(), "reports")).toHaveLength(1);
    expect(await table(db(), "settings")).toEqual(
      expect.arrayContaining([
        { key: "admins", value: [WALLET] },
        { key: "owner", value: WALLET },
      ]),
    );
  });

  it("drops rows the contract does not have", async () => {
    await db().query(
      `INSERT INTO reports (id, day, readings, wh_total, submitted_at)
       VALUES (10, 86400, '[]', 1, 1)`,
    );
    const { chain } = chainWith([], { snapshots: [repaidSnapshot] });
    await new Indexer(db(), chain).runOnce();
    expect((await table(db(), "reports")).map((row) => row.day)).toEqual([String(MONDAY)]);
  });

  it("adds history from events older than the snapshot without rolling state back", async () => {
    const { chain } = chainWith(events, { snapshots: [repaidSnapshot] });
    await new Indexer(db(), chain).runOnce();
    // The replay starts with loan 10's creation, yet the newer snapshot must win.
    expect((await table(db(), "loans"))[0]).toMatchObject({ id: "10", phase: "Repaid" });
    expect((await table(db(), "payments")).length).toBeGreaterThan(0);
    expect(await table(db(), "claims")).toHaveLength(3);
  });

  it("reads every page, then resumes from the stored cursor", async () => {
    const { chain, getEvents } = chainWith(events);
    const indexer = new Indexer(db(), chain);
    expect(await indexer.runOnce()).toBe(events.length);
    expect(await indexer.runOnce()).toBe(0);
    // RPC returns short pages before the head, so a short page alone must not end the run.
    expect(getEvents).toHaveBeenCalledTimes(Math.ceil(events.length / PAGE) + 1);
    expect(getEvents.mock.lastCall![0].cursor).toBe(cursorAt(LATEST_LEDGER));
  });

  it("rebuilds when the stored cursor has aged out", async () => {
    await db().query("UPDATE indexer_state SET cursor = $1", [cursorAt(5)]);
    const { chain } = chainWith([], { snapshots: [repaidSnapshot], oldestLedger: 1_000 });
    await new Indexer(db(), chain).runOnce();
    expect(await table(db(), "loans")).toHaveLength(1);
    expect((await table(db(), "indexer_state"))[0]!.cursor).toBe(cursorAt(LATEST_LEDGER));
  });

  it("keeps its cursor and does not rebuild during an RPC outage", async () => {
    await db().query("UPDATE indexer_state SET cursor = $1", [cursorAt(5)]);
    const { chain, getEvents } = chainWith([]);
    getEvents.mockRejectedValue(new Error("socket hang up"));
    await expect(new Indexer(db(), chain).runOnce()).rejects.toThrow("socket hang up");
    expect((await table(db(), "indexer_state"))[0]!.cursor).toBe(cursorAt(5));
  });

  it("refuses a database that belongs to another contract", async () => {
    const indexer = new Indexer(db(), chainWith([]).chain);
    await indexer.claimDatabase();
    await indexer.claimDatabase();
    const other = new StellarService({ ...CONFIG, contractId: CONFIG.token.sac });
    await expect(new Indexer(db(), other).claimDatabase()).rejects.toThrow("separate database");
  });

  it("decodes phases from events by name", () => {
    const created = decodeContractEvent(events[0]!);
    expect(created).toMatchObject({ name: "LoanCreated", loanId: "1" });
    expect((created.data.loan as { phase: unknown }).phase).toEqual(["Funding"]);
  });
});
