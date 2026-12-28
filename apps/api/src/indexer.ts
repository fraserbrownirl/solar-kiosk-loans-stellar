import { jsonSafe } from "./db.js";
import type { Database } from "./db.js";
import { normalizeLoan, saveLoan, saveReport, saveWeek, StellarService } from "./chain.js";
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import type { PoolClient } from "pg";

export interface DecodedEvent {
  id: string;
  contractId: string;
  name: string;
  loanId: string;
  data: Record<string, any>;
  topic: unknown[];
  txHash: string;
  ledger: number;
  ledgerClosedAt: string;
}

export function decodeContractEvent(event: rpc.Api.EventResponse): DecodedEvent {
  const [nameValue, loanValue] = event.topic;
  if (!nameValue || !loanValue || !event.contractId) {
    throw new Error(`Malformed contract event ${event.id}`);
  }
  return {
    id: event.id,
    contractId: event.contractId.toString(),
    name: String(scValToNative(nameValue)),
    loanId: BigInt(scValToNative(loanValue) as string | number | bigint).toString(),
    data: scValToNative(event.value) as Record<string, any>,
    topic: event.topic.map((value) => jsonSafe(scValToNative(value))),
    txHash: event.txHash,
    ledger: event.ledger,
    ledgerClosedAt: event.ledgerClosedAt,
  };
}

export async function applyDecodedEvent(client: PoolClient, event: DecodedEvent): Promise<void> {
  const { loanId: id, data } = event;
  switch (event.name) {
    case "AdminsSet":
      await client.query(
        "INSERT INTO settings (key, value) VALUES ('admins', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [JSON.stringify(jsonSafe(data.admins))],
      );
      return;
    case "OwnerSet":
      await client.query(
        "INSERT INTO settings (key, value) VALUES ('owner', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [JSON.stringify(jsonSafe(data.owner))],
      );
      return;
    case "LoanCreated":
    case "LoanUpdated":
      await saveLoan(client, normalizeLoan(id, data.loan));
      return;
    case "Contributed":
      await client.query("UPDATE loans SET raised = $2 WHERE id = $1", [id, data.raised]);
      if (data.contributed !== undefined) {
        await client.query(
          `INSERT INTO positions (id, lender, contributed) VALUES ($1,$2,$3)
           ON CONFLICT (id, lender) DO UPDATE SET contributed = EXCLUDED.contributed`,
          [id, data.lender, data.contributed],
        );
      } else {
        await client.query(
          `INSERT INTO positions (id, lender, contributed) VALUES ($1,$2,$3)
           ON CONFLICT (id, lender) DO UPDATE SET contributed = positions.contributed + EXCLUDED.contributed`,
          [id, data.lender, data.amount],
        );
      }
      return;
    case "Funded":
      await client.query("UPDATE loans SET phase = 'Funded', raised = $2 WHERE id = $1", [
        id,
        data.raised,
      ]);
      return;
    case "RefundingStarted":
      await client.query("UPDATE loans SET phase = 'Refunding' WHERE id = $1", [id]);
      return;
    case "Refunded":
      await client.query(
        "UPDATE positions SET refunded = TRUE, contributed = 0 WHERE id = $1 AND lender = $2",
        [id, data.lender],
      );
      if (data.raised !== undefined) {
        await client.query("UPDATE loans SET raised = $2 WHERE id = $1", [id, data.raised]);
      }
      await client.query(
        "INSERT INTO refunds (event_id, id, lender, amount, tx_hash, ledger) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [event.id, id, data.lender, data.amount, event.txHash, event.ledger],
      );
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
      await saveReport(client, {
        id,
        day: Number(data.day),
        readings: data.report.readings.map(Number),
        wh_total: String(data.report.wh_total),
        submitted_at: Number(data.report.submitted_at),
        tx_hash: event.txHash,
      });
      return;
    case "WeekInvoiced":
      await saveWeek(client, {
        id,
        week: Number(data.week),
        wh_total: String(data.invoice.wh_total),
        due: String(data.invoice.due),
        paid: String(data.invoice.paid),
        outstanding: String(data.invoice.due),
        tx_hash: event.txHash,
      });
      await client.query(
        data.total_invoiced !== undefined
          ? "UPDATE loans SET total_invoiced = $2, next_week = $3 WHERE id = $1"
          : "UPDATE loans SET total_invoiced = total_invoiced + $2, next_week = $3 WHERE id = $1",
        [id, data.total_invoiced ?? data.invoice.due, data.next_week],
      );
      return;
    case "Paid":
      await client.query("UPDATE loans SET total_paid = $2 WHERE id = $1", [id, data.total_paid]);
      await client.query(
        "INSERT INTO payments (event_id, id, operator, amount, total_paid, settled, tx_hash, ledger) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING",
        [
          event.id,
          id,
          data.operator,
          data.amount,
          data.total_paid,
          JSON.stringify(jsonSafe(data.settled)),
          event.txHash,
          event.ledger,
        ],
      );
      for (const settlement of data.settled) {
        await client.query(
          settlement.paid !== undefined
            ? "UPDATE weeks SET paid = $3 WHERE id = $1 AND week = $2"
            : "UPDATE weeks SET paid = paid + $3 WHERE id = $1 AND week = $2",
          [id, settlement.week, settlement.paid ?? settlement.amount],
        );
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
      await client.query(
        data.claimed !== undefined
          ? "UPDATE positions SET claimed = $3 WHERE id = $1 AND lender = $2"
          : "UPDATE positions SET claimed = claimed + $3 WHERE id = $1 AND lender = $2",
        [id, data.lender, data.claimed ?? data.amount],
      );
      await client.query(
        "INSERT INTO claims (event_id, id, lender, amount, total_claimed, tx_hash, ledger) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
        [event.id, id, data.lender, data.amount, data.total_claimed, event.txHash, event.ledger],
      );
      return;
    default:
      throw new Error(`Unknown contract event ${event.name}`);
  }
}

async function recordHistoricalEvent(client: PoolClient, event: DecodedEvent): Promise<void> {
  const { loanId: id, data } = event;
  switch (event.name) {
    case "Refunded":
      await client.query(
        "INSERT INTO refunds (event_id, id, lender, amount, tx_hash, ledger) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [event.id, id, data.lender, data.amount, event.txHash, event.ledger],
      );
      return;
    case "Paid":
      await client.query(
        "INSERT INTO payments (event_id, id, operator, amount, total_paid, settled, tx_hash, ledger) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING",
        [
          event.id,
          id,
          data.operator,
          data.amount,
          data.total_paid,
          JSON.stringify(jsonSafe(data.settled)),
          event.txHash,
          event.ledger,
        ],
      );
      return;
    case "Claimed":
      await client.query(
        "INSERT INTO claims (event_id, id, lender, amount, total_claimed, tx_hash, ledger) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
        [event.id, id, data.lender, data.amount, data.total_claimed, event.txHash, event.ledger],
      );
      return;
    default:
      return;
  }
}

export class Indexer {
  constructor(
    private readonly db: Database,
    private readonly chain: StellarService,
  ) {}

  async processEvents(
    events: rpc.Api.EventResponse[],
    cursor: string,
    snapshotLedger: number | null = null,
  ): Promise<number> {
    return this.db.transaction(async (client) => {
      let applied = 0;
      for (const raw of events) {
        const event = decodeContractEvent(raw);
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
        if (inserted.rowCount) {
          if (snapshotLedger !== null && event.ledger <= snapshotLedger) {
            await recordHistoricalEvent(client, event);
          } else {
            await applyDecodedEvent(client, event);
          }
          applied += 1;
        }
      }
      await client.query("UPDATE indexer_state SET cursor = $1 WHERE singleton = TRUE", [cursor]);
      return applied;
    });
  }

  async runOnce(): Promise<number> {
    const state = await this.db.query("SELECT cursor FROM indexer_state WHERE singleton = TRUE");
    let cursor = state.rows[0]?.cursor as string | null;
    let nextStart: number | null = null;
    let latestLedger: number | null = null;
    let applied = 0;
    let recoveryAttempts = 0;
    let snapshotLedger: number | null = null;
    for (;;) {
      const filters = [{ type: "contract" as const, contractIds: [this.chain.config.contractId] }];
      try {
        if (!cursor && nextStart === null) {
          const health = await this.chain.rpc.getHealth();
          nextStart = health.oldestLedger;
          latestLedger = health.latestLedger;
        }
        const response = await this.chain.rpc.getEvents(
          cursor
            ? { filters, cursor, limit: 100 }
            : {
                filters,
                startLedger: nextStart!,
                endLedger: Math.min(nextStart! + 4999, latestLedger!),
                limit: 100,
              },
        );
        applied += await this.processEvents(response.events, response.cursor, snapshotLedger);
        cursor = response.cursor;
        recoveryAttempts = 0;
        if (response.events.length < 100) {
          if (nextStart !== null && nextStart + 4999 < latestLedger!) {
            nextStart += 5000;
            cursor = null;
            continue;
          }
          return applied;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : JSON.stringify(error);
        if (!/cursor|ledger.*range|older than|startLedger/i.test(message)) throw error;
        if (recoveryAttempts >= 3) throw error;
        recoveryAttempts += 1;
        if (cursor) snapshotLedger = await this.rebuild();
        cursor = null;
        nextStart = null;
        latestLedger = null;
      }
    }
  }

  async rebuild(): Promise<number> {
    const health = await this.chain.rpc.getHealth();
    const ids = await this.chain.loanIds();
    const ledgerTime = await this.chain.latestLedgerTime();
    await this.db.transaction(async (client) => {
      for (const id of ids) await this.chain.syncLoan(client, id, ledgerTime);
      const [admins, owner] = await Promise.all([
        this.chain.query<unknown[]>("admins"),
        this.chain.query<unknown>("owner"),
      ]);
      await client.query(
        "INSERT INTO settings (key, value) VALUES ('admins', $1), ('owner', $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [JSON.stringify(jsonSafe(admins)), JSON.stringify(jsonSafe(owner))],
      );
      await client.query("UPDATE indexer_state SET cursor = NULL WHERE singleton = TRUE");
    });
    return health.latestLedger;
  }
}
