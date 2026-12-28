import { type rpc, scValToNative } from "@stellar/stellar-sdk";
import type { PoolClient } from "pg";

import { normalizeLoan, normalizeReport, normalizeWeek, type StellarService } from "./chain.js";
import { type Database, jsonSafe } from "./db.js";
import { errorMessage } from "./errors.js";
import { saveLoan, saveReport, saveSetting, saveSnapshot, saveWeek } from "./read-model.js";

const PAGE_SIZE = 100;

export interface DecodedEvent {
  id: string;
  contractId: string;
  name: string;
  loanId: string;
  data: Record<string, unknown>;
  topic: unknown[];
  txHash: string;
  ledger: number;
  ledgerClosedAt: string;
}

export function decodeContractEvent(event: rpc.Api.EventResponse): DecodedEvent {
  const [name, loanId] = event.topic;
  if (!name || !loanId || !event.contractId) {
    throw new Error(`Malformed contract event ${event.id}`);
  }
  return {
    id: event.id,
    contractId: event.contractId.toString(),
    name: String(scValToNative(name)),
    loanId: String(scValToNative(loanId)),
    data: scValToNative(event.value) as Record<string, unknown>,
    topic: event.topic.map((value) => jsonSafe(scValToNative(value))),
    txHash: event.txHash,
    ledger: event.ledger,
    ledgerClosedAt: event.ledgerClosedAt,
  };
}

/** Event cursors start with a TOID, whose upper 32 bits are the ledger sequence. */
function cursorLedger(cursor: string): number {
  return Number(BigInt(cursor.split("-")[0]!) >> 32n);
}

function isOutsideRetention(error: unknown): boolean {
  return /cursor|ledger range|startLedger/i.test(errorMessage(error));
}

/**
 * Records facts that only events carry: payment, claim, and refund rows, and the transaction that
 * produced each report and invoice. Safe to run for events older than the current loan state.
 */
async function recordHistory(client: PoolClient, event: DecodedEvent): Promise<void> {
  const { loanId: id, data, txHash, ledger } = event;
  switch (event.name) {
    case "Refunded":
      await client.query(
        `INSERT INTO refunds (event_id, id, lender, amount, tx_hash, ledger)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [event.id, id, data.lender, data.amount, txHash, ledger],
      );
      return;
    case "Paid":
      await client.query(
        `INSERT INTO payments (event_id, id, operator, amount, total_paid, settled, tx_hash, ledger)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [
          event.id,
          id,
          data.operator,
          data.amount,
          data.total_paid,
          JSON.stringify(jsonSafe(data.settled)),
          txHash,
          ledger,
        ],
      );
      return;
    case "Claimed":
      await client.query(
        `INSERT INTO claims (event_id, id, lender, amount, total_claimed, tx_hash, ledger)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [event.id, id, data.lender, data.amount, data.total_claimed, txHash, ledger],
      );
      return;
    case "ReportSubmitted":
      await client.query("UPDATE reports SET tx_hash = $3 WHERE id = $1 AND day = $2", [
        id,
        data.day,
        txHash,
      ]);
      return;
    case "WeekInvoiced":
      await client.query("UPDATE weeks SET tx_hash = $3 WHERE id = $1 AND week = $2", [
        id,
        data.week,
        txHash,
      ]);
      return;
  }
}

/**
 * Applies an event to loan state. Events carry resulting totals rather than deltas, so replaying a
 * contiguous run of them always converges on the contract's state.
 */
async function applyState(client: PoolClient, event: DecodedEvent): Promise<void> {
  const { loanId: id, data } = event;
  switch (event.name) {
    case "AdminsSet":
      await saveSetting(client, "admins", jsonSafe(data.admins));
      return;
    case "OwnerSet":
      await saveSetting(client, "owner", jsonSafe(data.owner));
      return;
    case "LoanCreated":
    case "LoanUpdated":
      await saveLoan(client, normalizeLoan(id, data.loan));
      return;
    case "Contributed":
      await client.query("UPDATE loans SET raised = $2 WHERE id = $1", [id, data.raised]);
      await client.query(
        `INSERT INTO positions (id, lender, contributed) VALUES ($1,$2,$3)
         ON CONFLICT (id, lender) DO UPDATE SET contributed = EXCLUDED.contributed`,
        [id, data.lender, data.contributed],
      );
      return;
    case "Funded":
      // The contract stamps funded_at with the ledger close time of this same transaction.
      await client.query(
        "UPDATE loans SET phase = 'Funded', raised = $2, funded_at = $3 WHERE id = $1",
        [id, data.raised, Date.parse(event.ledgerClosedAt) / 1000],
      );
      return;
    case "RefundingStarted":
      await client.query("UPDATE loans SET phase = 'Refunding' WHERE id = $1", [id]);
      return;
    case "Refunded":
      await client.query(
        "UPDATE positions SET refunded = TRUE, contributed = 0 WHERE id = $1 AND lender = $2",
        [id, data.lender],
      );
      await client.query("UPDATE loans SET raised = $2 WHERE id = $1", [id, data.raised]);
      return;
    case "Disbursed":
      await client.query("UPDATE loans SET phase = 'Disbursed' WHERE id = $1", [id]);
      return;
    case "Activated":
      await client.query(
        "UPDATE loans SET phase = 'Active', first_day = $2, next_week = $3 WHERE id = $1",
        [id, data.first_day, data.next_week],
      );
      return;
    case "ReportSubmitted":
      await saveReport(client, normalizeReport(id, Number(data.day), data.report, event.txHash));
      return;
    case "WeekInvoiced":
      await saveWeek(client, normalizeWeek(id, Number(data.week), data.invoice, event.txHash));
      await client.query("UPDATE loans SET total_invoiced = $2, next_week = $3 WHERE id = $1", [
        id,
        data.total_invoiced,
        data.next_week,
      ]);
      return;
    case "Paid":
      await client.query("UPDATE loans SET total_paid = $2 WHERE id = $1", [id, data.total_paid]);
      for (const { week, paid } of data.settled as Array<{ week: bigint; paid: bigint }>) {
        await client.query("UPDATE weeks SET paid = $3 WHERE id = $1 AND week = $2", [
          id,
          week,
          paid,
        ]);
      }
      return;
    case "Repaid":
      await client.query("UPDATE loans SET phase = 'Repaid', total_paid = $2 WHERE id = $1", [
        id,
        data.total_paid,
      ]);
      return;
    case "Claimed":
      await client.query("UPDATE loans SET total_claimed = $2 WHERE id = $1", [
        id,
        data.total_claimed,
      ]);
      await client.query("UPDATE positions SET claimed = $3 WHERE id = $1 AND lender = $2", [
        id,
        data.lender,
        data.claimed,
      ]);
      return;
    default:
      throw new Error(`Unknown contract event ${event.name}`);
  }
}

/**
 * Mirrors the contract into PostgreSQL.
 *
 * RPC providers keep only about seven days of events, so events alone cannot rebuild older loans.
 * With no usable cursor the indexer therefore reads every loan from contract views, remembers the
 * ledger of that snapshot, and then replays the retained events: those up to the snapshot only add
 * history, and later ones update state as usual.
 */
export class Indexer {
  constructor(
    private readonly db: Database,
    private readonly chain: StellarService,
  ) {}

  /** Pins the database to this contract, refusing one that already belongs to another. */
  async claimDatabase(): Promise<void> {
    const { contractId } = this.chain.config;
    const { rows } = await this.db.query<{ contract_id: string }>(
      `UPDATE indexer_state SET contract_id = COALESCE(contract_id, $1)
       WHERE singleton RETURNING contract_id`,
      [contractId],
    );
    const owner = rows[0]?.contract_id;
    if (owner !== contractId) {
      throw new Error(
        `This database indexes contract ${owner}, not ${contractId}. Use a separate database per deployment.`,
      );
    }
  }

  /** Catches up to the latest ledger and returns the number of new events. */
  async runOnce(): Promise<number> {
    const { rows } = await this.db.query<{ cursor: string | null }>(
      "SELECT cursor FROM indexer_state WHERE singleton",
    );
    const cursor = rows[0]?.cursor;
    if (cursor) {
      try {
        return await this.follow({ cursor });
      } catch (error) {
        if (!isOutsideRetention(error)) throw error;
      }
    }
    await this.rebuild();
    const { oldestLedger } = await this.chain.rpc.getHealth();
    return this.follow({ startLedger: oldestLedger });
  }

  /** Replaces loan state with the contract's current views. */
  async rebuild(): Promise<void> {
    // Read the ledger first: anything that happens during the reads is replayed afterwards.
    const { latestLedger } = await this.chain.rpc.getHealth();
    const [ids, admins, owner] = await Promise.all([
      this.chain.loanIds(),
      this.chain.admins(),
      this.chain.owner(),
    ]);
    for (const id of ids) {
      const snapshot = await this.chain.loanSnapshot(id);
      await this.db.transaction((client) => saveSnapshot(client, snapshot));
    }
    await this.db.transaction(async (client) => {
      await saveSetting(client, "admins", admins);
      await saveSetting(client, "owner", owner);
      await client.query(
        "UPDATE indexer_state SET cursor = NULL, snapshot_ledger = $1 WHERE singleton",
        [latestLedger],
      );
    });
  }

  private async follow(start: { cursor: string } | { startLedger: number }): Promise<number> {
    const filters = [{ type: "contract" as const, contractIds: [this.chain.config.contractId] }];
    let applied = 0;
    let page = await this.chain.rpc.getEvents({ filters, limit: PAGE_SIZE, ...start });
    for (;;) {
      applied += await this.processEvents(page.events, page.cursor);
      // A short page is not the end: RPC also stops after scanning a fixed number of ledgers.
      const caughtUp =
        page.events.length < PAGE_SIZE && cursorLedger(page.cursor) >= page.latestLedger;
      if (caughtUp) return applied;
      page = await this.chain.rpc.getEvents({ filters, limit: PAGE_SIZE, cursor: page.cursor });
    }
  }

  /** Stores one page and its cursor atomically. Events already stored are skipped. */
  async processEvents(events: rpc.Api.EventResponse[], cursor: string): Promise<number> {
    return this.db.transaction(async (client) => {
      const { rows } = await client.query<{ snapshot_ledger: string | null }>(
        "SELECT snapshot_ledger FROM indexer_state WHERE singleton FOR UPDATE",
      );
      const snapshotLedger = Number(rows[0]?.snapshot_ledger ?? 0);
      let applied = 0;
      for (const event of events.map(decodeContractEvent)) {
        const inserted = await client.query(
          `INSERT INTO raw_events (id, contract_id, name, loan_id, topic, data, tx_hash, ledger, ledger_closed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
          [
            event.id,
            event.contractId,
            event.name,
            event.loanId,
            JSON.stringify(event.topic),
            JSON.stringify(jsonSafe(event.data)),
            event.txHash,
            event.ledger,
            event.ledgerClosedAt,
          ],
        );
        if (!inserted.rowCount) continue;
        if (event.ledger > snapshotLedger) await applyState(client, event);
        await recordHistory(client, event);
        applied += 1;
      }
      await client.query("UPDATE indexer_state SET cursor = $1 WHERE singleton", [cursor]);
      return applied;
    });
  }
}
