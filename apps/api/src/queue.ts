import { address, contractErrorCode, readingsScVal, u64 } from "@solar/shared";
import { type Keypair, rpc, type Transaction, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

import type { StellarService } from "./chain.js";
import type { Database } from "./db.js";
import { errorMessage } from "./errors.js";

const REPORTER_QUEUE_LOCK_KEY = 8842101;
const MAX_QUEUE_ATTEMPTS = 10;
const DEFAULT_MINIMUM_STROOPS = 50_000_000n;

export interface BumpKeys {
  lenders: string[];
  weeks: number[];
  days: number[];
}

export type ReporterJob =
  | { kind: "report"; day: number; readings: number[] }
  | { kind: "close_week"; week: number }
  | ({ kind: "bump" } & BumpKeys);

interface SignedEnvelope {
  xdr: string;
  hash: string;
  timeBounds: number;
}

interface QueueItem {
  id: number;
  loanId: string;
  job: ReporterJob;
  attempts: number;
  envelope: SignedEnvelope | null;
}

/** `processed` moves on to the next item; `retry-later` keeps this one at the head of the queue. */
export type QueueResult = "processed" | "retry-later" | "empty";

function parseJob(row: Record<string, unknown>): ReporterJob {
  const payload = (row.payload ?? {}) as Partial<BumpKeys> & { readings?: number[] };
  switch (row.kind) {
    case "report":
      if (row.day === null || !payload.readings)
        throw new Error(`Queue item ${String(row.id)} is invalid`);
      return { kind: "report", day: Number(row.day), readings: payload.readings };
    case "close_week":
      if (row.week === null) throw new Error(`Queue item ${String(row.id)} is invalid`);
      return { kind: "close_week", week: Number(row.week) };
    case "bump":
      return {
        kind: "bump",
        lenders: payload.lenders ?? [],
        weeks: payload.weeks ?? [],
        days: payload.days ?? [],
      };
    default:
      throw new Error(`Unknown queue item kind ${String(row.kind)}`);
  }
}

function parseItem(row: Record<string, unknown>): QueueItem {
  return {
    id: Number(row.id),
    loanId: String(row.loan_id),
    job: parseJob(row),
    attempts: Number(row.attempts),
    envelope:
      typeof row.signed_xdr === "string"
        ? {
            xdr: row.signed_xdr,
            hash: String(row.tx_hash),
            timeBounds: Number(row.time_bounds),
          }
        : null,
  };
}

/** The contract function and arguments that carry out a job. */
export function jobInvocation(
  loanId: string,
  job: ReporterJob,
): { method: string; args: xdr.ScVal[] } {
  const id = u64(loanId);
  switch (job.kind) {
    case "report":
      return { method: "submit_report", args: [id, u64(job.day), readingsScVal(job.readings)] };
    case "close_week":
      return { method: "close_week", args: [id, u64(job.week)] };
    case "bump":
      return {
        method: "bump",
        args: [
          id,
          xdr.ScVal.scvVec(job.lenders.map(address)),
          xdr.ScVal.scvVec(job.weeks.map(u64)),
          xdr.ScVal.scvVec(job.days.map(u64)),
        ],
      };
  }
}

/**
 * Sends every reporter transaction, one at a time and in order.
 *
 * Stellar allows one pending transaction per source account, so reports, week closes, and storage
 * bumps share this queue. The signed envelope is stored before it is sent: after a crash or timeout
 * the same envelope is looked up or re-sent, and a new one is built only once the old one's time
 * bounds have passed and it can no longer land.
 *
 * Order matters for correctness. A week must never close ahead of a report queued before it,
 * because the contract bills missing days as zero.
 */
export class ReporterQueue {
  constructor(
    private readonly db: Database,
    private readonly chain: StellarService,
    private readonly reporter: Keypair,
    private readonly minimumStroops = DEFAULT_MINIMUM_STROOPS,
  ) {}

  /** Adds a job unless an identical one is already waiting. */
  async enqueue(loanId: string, job: ReporterJob): Promise<void> {
    const { kind, ...fields } = job;
    const day = job.kind === "report" ? job.day : null;
    const week = job.kind === "close_week" ? job.week : null;
    await this.db.query(
      `INSERT INTO reporter_queue (kind, loan_id, day, week, payload)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [kind, loanId, day, week, JSON.stringify(fields)],
    );
  }

  /** Processes items until the queue is empty or its head has to wait. */
  async processAll(): Promise<void> {
    let result: QueueResult;
    do result = await this.processNext();
    while (result === "processed");
  }

  async processNext(): Promise<QueueResult> {
    const lockClient = await this.db.pool.connect();
    try {
      const lock = await lockClient.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock($1) AS locked",
        [REPORTER_QUEUE_LOCK_KEY],
      );
      if (!lock.rows[0]?.locked) return "retry-later";
      try {
        return await this.processHead();
      } finally {
        await lockClient.query("SELECT pg_advisory_unlock($1)", [REPORTER_QUEUE_LOCK_KEY]);
      }
    } finally {
      lockClient.release();
    }
  }

  private async processHead(): Promise<QueueResult> {
    const { rows } = await this.db.query(
      "SELECT * FROM reporter_queue WHERE status IN ('pending', 'sent') ORDER BY id LIMIT 1",
    );
    if (!rows[0]) return "empty";
    const item = parseItem(rows[0]);
    try {
      if (await this.alreadyOnChain(item)) return await this.succeed(item, "Already on-chain");
      if (!item.envelope) {
        const balance = BigInt(await this.chain.nativeBalance(this.reporter.publicKey()));
        if (balance < this.minimumStroops) {
          return await this.retryLater(
            item,
            `Reporter XLM balance ${balance} stroops is below ${this.minimumStroops}`,
          );
        }
        item.envelope = await this.signAndStore(item);
      }
      return await this.submit(item, item.envelope);
    } catch (error) {
      return this.handleFailure(item, error);
    }
  }

  private async alreadyOnChain({ loanId, job }: QueueItem): Promise<boolean> {
    if (job.kind === "close_week") return Boolean(await this.chain.week(loanId, job.week));
    if (job.kind === "bump") return false;
    const report = await this.chain.report(loanId, job.day);
    // A different report for the same day is a correction, which the contract accepts until billed.
    return report !== null && String(report.readings) === String(job.readings);
  }

  private async signAndStore(item: QueueItem): Promise<SignedEnvelope> {
    const { method, args } = jobInvocation(item.loanId, item.job);
    const signed = await this.chain.signedInvocation(this.reporter, method, args);
    const envelope = {
      xdr: signed.transaction.toXDR(),
      hash: signed.hash,
      timeBounds: signed.timeBounds,
    };
    await this.db.query(
      `UPDATE reporter_queue SET signed_xdr = $2, tx_hash = $3, time_bounds = $4,
         status = 'sent', last_error = NULL, updated_at = now() WHERE id = $1`,
      [item.id, envelope.xdr, envelope.hash, envelope.timeBounds],
    );
    await this.logAttempt(item, "built", envelope.hash);
    return envelope;
  }

  private async submit(item: QueueItem, envelope: SignedEnvelope): Promise<QueueResult> {
    const known = await this.chain.rpc.getTransaction(envelope.hash);
    if (known.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
      return this.settle(item, envelope, known.status);
    }
    if ((await this.chain.latestLedgerTime()) > envelope.timeBounds) {
      return this.discardExpired(item);
    }
    const transaction = TransactionBuilder.fromXDR(
      envelope.xdr,
      this.chain.config.networkPassphrase,
    ) as Transaction;
    const sent = await this.chain.rpc.sendTransaction(transaction);
    if (sent.status === "ERROR") {
      const reason = sent.errorResult?.toXDR("base64") ?? "no result";
      return this.retryLater(item, `RPC rejected the transaction: ${reason}`);
    }
    if (sent.status === "TRY_AGAIN_LATER") {
      return this.retryLater(item, "RPC asked the reporter to try again later");
    }
    const final = await this.chain.rpc.pollTransaction(envelope.hash, { attempts: 20 });
    return this.settle(item, envelope, final.status);
  }

  private async settle(
    item: QueueItem,
    envelope: SignedEnvelope,
    status: rpc.Api.GetTransactionStatus,
  ): Promise<QueueResult> {
    switch (status) {
      case rpc.Api.GetTransactionStatus.SUCCESS:
        return this.succeed(item, envelope.hash);
      case rpc.Api.GetTransactionStatus.FAILED:
        return this.fail(item, `Transaction failed: ${envelope.hash}`);
      case rpc.Api.GetTransactionStatus.NOT_FOUND:
        return this.retryLater(item, "Transaction is not yet confirmed");
    }
  }

  private async handleFailure(item: QueueItem, error: unknown): Promise<QueueResult> {
    const message = errorMessage(error);
    // Once signed, an envelope may still land, so only unsigned work can fail permanently.
    const rejectedByContract = !item.envelope && contractErrorCode(error) !== null;
    if (rejectedByContract || item.attempts + 1 >= MAX_QUEUE_ATTEMPTS) {
      return this.fail(item, message);
    }
    await this.db.query("UPDATE reporter_queue SET attempts = attempts + 1 WHERE id = $1", [
      item.id,
    ]);
    return this.retryLater(item, message);
  }

  private async discardExpired(item: QueueItem): Promise<QueueResult> {
    await this.db.query(
      `UPDATE reporter_queue SET status = 'pending', signed_xdr = NULL, tx_hash = NULL,
         time_bounds = NULL WHERE id = $1`,
      [item.id],
    );
    return this.retryLater(item, "Time bounds expired; the transaction will be rebuilt");
  }

  private async succeed(item: QueueItem, detail: string): Promise<QueueResult> {
    await this.db.query(
      `UPDATE reporter_queue SET status = 'succeeded', last_error = NULL, updated_at = now()
       WHERE id = $1`,
      [item.id],
    );
    await this.logAttempt(item, "succeeded", detail);
    return "processed";
  }

  private async fail(item: QueueItem, reason: string): Promise<QueueResult> {
    await this.db.query(
      `UPDATE reporter_queue SET status = 'failed', last_error = $2, updated_at = now()
       WHERE id = $1`,
      [item.id, reason],
    );
    await this.logAttempt(item, "failed", reason);
    return "processed";
  }

  private async retryLater(item: QueueItem, reason: string): Promise<QueueResult> {
    await this.db.query(
      "UPDATE reporter_queue SET last_error = $2, updated_at = now() WHERE id = $1",
      [item.id, reason],
    );
    await this.logAttempt(item, "retry-later", reason);
    return "retry-later";
  }

  private async logAttempt(item: QueueItem, outcome: string, detail: string): Promise<void> {
    await this.db.query(
      "INSERT INTO reporter_attempts (queue_id, outcome, detail) VALUES ($1,$2,$3)",
      [item.id, outcome, detail],
    );
  }
}
