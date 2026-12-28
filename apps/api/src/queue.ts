import { Keypair, rpc, Transaction, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

import type { Database } from "./db.js";
import { address, i128, readingsScVal, StellarService, u64 } from "./chain.js";

const REPORTER_QUEUE_LOCK_KEY = 8842101;
const MAX_QUEUE_ATTEMPTS = 10;

function isPermanentSimulationError(message: string): boolean {
  return /Error\(Contract,\s*#\d+\)|MisalignedTimestamp|WeekAlreadyInvoiced|InvalidPhase|InvalidInput|ReportExists/i.test(
    message,
  );
}

export function queueMethod(kind: QueueItem["kind"]): string {
  return kind === "report" ? "submit_report" : kind;
}

export interface QueueItem {
  id: number;
  kind: "report" | "close_week" | "bump";
  loan_id: string;
  day: number | null;
  week: number | null;
  payload: { readings?: number[]; lenders?: string[]; weeks?: number[]; days?: number[] } | null;
  status: "pending" | "sent" | "succeeded" | "failed";
  attempts: number;
  signed_xdr: string | null;
  tx_hash: string | null;
  time_bounds: number | null;
  last_error: string | null;
}

function mapQueueItem(row: Record<string, any>): QueueItem {
  return {
    ...row,
    id: Number(row.id),
    loan_id: String(row.loan_id),
    day: row.day === null ? null : Number(row.day),
    week: row.week === null ? null : Number(row.week),
    time_bounds: row.time_bounds === null ? null : Number(row.time_bounds),
  } as QueueItem;
}

export class ReporterQueue {
  constructor(
    private readonly db: Database,
    private readonly chain: StellarService,
    private readonly reporter: Keypair,
    private readonly minimumStroops = 50_000_000n,
  ) {}

  async enqueue(
    kind: QueueItem["kind"],
    loanId: string,
    options: {
      day?: number;
      week?: number;
      readings?: number[];
      lenders?: string[];
      weeks?: number[];
      days?: number[];
    } = {},
  ): Promise<void> {
    const payload =
      options.readings || options.lenders || options.weeks || options.days
        ? JSON.stringify({
            readings: options.readings,
            lenders: options.lenders,
            weeks: options.weeks,
            days: options.days,
          })
        : null;
    await this.db.query(
      `INSERT INTO reporter_queue (kind, loan_id, day, week, payload)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [kind, loanId, options.day ?? null, options.week ?? null, payload],
    );
  }

  private async record(
    item: QueueItem,
    outcome: string,
    detail: string | null,
    changes = "",
  ): Promise<void> {
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE reporter_queue SET status = $2, last_error = $3, updated_at = now() ${changes} WHERE id = $1`,
        [
          item.id,
          outcome === "succeeded" ? "succeeded" : outcome === "failed" ? "failed" : item.status,
          detail,
        ],
      );
      await client.query(
        "INSERT INTO reporter_attempts (queue_id, outcome, detail) VALUES ($1,$2,$3)",
        [item.id, outcome, detail],
      );
    });
  }

  private async alreadyComplete(item: QueueItem): Promise<boolean> {
    if (item.kind === "report" && item.day !== null) {
      const existing = await this.chain.report(item.loan_id, item.day);
      if (!existing) return false;
      const readings = item.payload?.readings;
      return !readings || JSON.stringify(existing.readings) === JSON.stringify(readings);
    }
    if (item.kind === "close_week" && item.week !== null) {
      return Boolean(await this.chain.week(item.loan_id, item.week));
    }
    return false;
  }

  private args(item: QueueItem): xdr.ScVal[] {
    if (item.kind === "report") {
      if (item.day === null || !item.payload?.readings)
        throw new Error("Report queue item has no readings");
      return [u64(item.loan_id), u64(item.day), readingsScVal(item.payload.readings)];
    }
    if (item.kind === "close_week") {
      if (item.week === null) throw new Error("Week queue item has no week");
      return [u64(item.loan_id), u64(item.week)];
    }
    return [
      u64(item.loan_id),
      xdr.ScVal.scvVec((item.payload?.lenders ?? []).map(address)),
      xdr.ScVal.scvVec((item.payload?.weeks ?? []).map(u64)),
      xdr.ScVal.scvVec((item.payload?.days ?? []).map(u64)),
    ];
  }

  async processNext(): Promise<"processed" | "retry-later" | "empty"> {
    const lockClient = await this.db.pool.connect();
    try {
      const lockResult = await lockClient.query("SELECT pg_try_advisory_lock($1) AS locked", [
        REPORTER_QUEUE_LOCK_KEY,
      ]);
      if (!lockResult.rows[0]?.locked) return "retry-later";
      try {
        return await this.processNextLocked();
      } finally {
        await lockClient
          .query("SELECT pg_advisory_unlock($1)", [REPORTER_QUEUE_LOCK_KEY])
          .catch(() => undefined);
      }
    } finally {
      lockClient.release();
    }
  }

  private async processNextLocked(): Promise<"processed" | "retry-later" | "empty"> {
    const result = await this.db.query(
      "SELECT * FROM reporter_queue WHERE status IN ('pending', 'sent') ORDER BY id LIMIT 1",
    );
    const row = result.rows[0];
    if (!row) return "empty";
    let item = mapQueueItem(row);
    try {
      if (await this.alreadyComplete(item)) {
        await this.record(item, "succeeded", "Already present on-chain");
        return "processed";
      }
      if (!item.signed_xdr) {
        const balance = BigInt(await this.chain.nativeBalance(this.reporter.publicKey()));
        if (balance < this.minimumStroops) {
          item.status = "pending";
          await this.record(
            item,
            "retry-later",
            `Reporter XLM balance ${balance} stroops is below ${this.minimumStroops}`,
          );
          return "retry-later";
        }
        const signed = await this.chain.signedInvocation(
          this.reporter,
          queueMethod(item.kind),
          this.args(item),
        );
        await this.db.query(
          `UPDATE reporter_queue SET signed_xdr = $2, tx_hash = $3, time_bounds = $4,
            status = 'sent', attempts = attempts + 1, last_error = NULL, updated_at = now() WHERE id = $1`,
          [item.id, signed.transaction.toXDR(), signed.hash, signed.timeBounds],
        );
        await this.db.query(
          "INSERT INTO reporter_attempts (queue_id, outcome, detail) VALUES ($1, 'built', $2)",
          [item.id, signed.hash],
        );
        const refreshed = await this.db.query("SELECT * FROM reporter_queue WHERE id = $1", [
          item.id,
        ]);
        item = mapQueueItem(refreshed.rows[0]!);
      }

      const current = await this.chain.rpc.getTransaction(item.tx_hash!);
      if (current.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        await this.record(item, "succeeded", item.tx_hash);
        return "processed";
      }
      if (current.status === rpc.Api.GetTransactionStatus.FAILED) {
        await this.record(item, "failed", `Transaction failed: ${item.tx_hash}`);
        return "processed";
      }
      const ledgerTime = await this.chain.latestLedgerTime();
      if (item.time_bounds !== null && ledgerTime > item.time_bounds) {
        await this.db.query(
          `UPDATE reporter_queue SET status = 'pending', signed_xdr = NULL, tx_hash = NULL,
            time_bounds = NULL, last_error = 'Time bounds expired; rebuild with a fresh sequence number', updated_at = now() WHERE id = $1`,
          [item.id],
        );
        return "retry-later";
      }

      const transaction = TransactionBuilder.fromXDR(
        item.signed_xdr!,
        this.chain.config.networkPassphrase,
      ) as Transaction;
      const sent = await this.chain.rpc.sendTransaction(transaction);
      if (sent.status === "ERROR") {
        item.status = "sent";
        await this.record(
          item,
          "retry-later",
          sent.errorResult?.toXDR("base64") ?? "RPC rejected the transaction",
        );
        return "retry-later";
      }
      if (sent.status === "TRY_AGAIN_LATER") {
        item.status = "sent";
        await this.record(item, "retry-later", "RPC asked the reporter to try again later");
        return "retry-later";
      }
      const final = await this.chain.rpc.pollTransaction(item.tx_hash!, { attempts: 20 });
      if (final.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        await this.record(item, "succeeded", item.tx_hash);
        return "processed";
      }
      if (final.status === rpc.Api.GetTransactionStatus.FAILED) {
        await this.record(item, "failed", `Transaction failed: ${item.tx_hash}`);
        return "processed";
      }
      item.status = "sent";
      await this.record(item, "retry-later", "Transaction remains within its time bounds");
      return "retry-later";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const nextAttempts = item.attempts + 1;
      if (
        (!item.signed_xdr && isPermanentSimulationError(message)) ||
        nextAttempts >= MAX_QUEUE_ATTEMPTS
      ) {
        await this.record(item, "failed", message, ", attempts = attempts + 1");
        return "processed";
      }
      item.status = item.signed_xdr ? "sent" : "pending";
      await this.record(item, "retry-later", message, ", attempts = attempts + 1");
      return "retry-later";
    }
  }

  async processAll(limit = 100): Promise<void> {
    for (let count = 0; count < limit; count += 1) {
      if ((await this.processNext()) !== "processed") return;
    }
    throw new Error(`Reporter queue did not drain within ${limit} items`);
  }
}
