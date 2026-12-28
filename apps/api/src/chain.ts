import {
  assertDeployedTokenMatches,
  CONTRACT_ERRORS,
  contractErrorCode,
  DAY_SECONDS,
  daysBetween,
  type Loan,
  parsePhase,
  type PublicConfig,
  type ReportView,
  utcDayStart,
  WEEK_SECONDS,
  type WeekView,
  weekStart,
} from "@solar/shared";
import {
  Asset,
  BASE_FEE,
  Contract,
  contract,
  type Keypair,
  rpc,
  type Transaction,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";

import { mapConcurrent, retry } from "./concurrency.js";

/** Transactions expire five minutes after the ledger they were built against. */
const TRANSACTION_LIFETIME_SECONDS = 300;
const VIEW_CONCURRENCY = 5;

type RawStruct = Record<string, unknown>;

export interface ChainPosition {
  contributed: string;
  index: string;
  pending_scaled: string;
  claimed: string;
  refunded: boolean;
}

/** Everything the read model stores about one loan, read from contract views. */
export interface LoanSnapshot {
  loan: Loan;
  positions: Array<{ lender: string; position: ChainPosition }>;
  reports: ReportView[];
  weeks: WeekView[];
}

export interface SignedInvocation {
  transaction: Transaction;
  hash: string;
  timeBounds: number;
}

/** Contract integers arrive as bigint; the API carries them as decimal strings. */
function amount(value: unknown): string {
  return BigInt(value as string | number | bigint).toString();
}

export function normalizeLoan(id: string, raw: unknown): Loan {
  const value = raw as RawStruct;
  const terms = value.terms as RawStruct;
  return {
    id,
    terms: {
      principal: amount(terms.principal),
      return_bps: Number(terms.return_bps),
      rate_per_kwh: amount(terms.rate_per_kwh),
      funding_deadline: Number(terms.funding_deadline),
      supplier: String(terms.supplier),
      operator: String(terms.operator),
      reporter: String(terms.reporter),
    },
    manager: String(value.manager),
    phase: parsePhase(value.phase),
    raised: amount(value.raised),
    total_owed: amount(value.total_owed),
    funded_at: Number(value.funded_at),
    first_day: Number(value.first_day),
    next_week: Number(value.next_week),
    total_invoiced: amount(value.total_invoiced),
    total_paid: amount(value.total_paid),
    total_claimed: amount(value.total_claimed),
    reward_index: amount(value.reward_index),
    reward_remainder: amount(value.reward_remainder),
  };
}

export function normalizePosition(raw: unknown): ChainPosition {
  const value = raw as RawStruct;
  return {
    contributed: amount(value.contributed),
    index: amount(value.index),
    pending_scaled: amount(value.pending_scaled),
    claimed: amount(value.claimed),
    refunded: Boolean(value.refunded),
  };
}

export function normalizeReport(
  id: string,
  day: number,
  raw: unknown,
  txHash: string | null = null,
): ReportView {
  const value = raw as RawStruct;
  return {
    id,
    day,
    readings: (value.readings as unknown[]).map(Number),
    wh_total: amount(value.wh_total),
    submitted_at: Number(value.submitted_at),
    tx_hash: txHash,
  };
}

export function normalizeWeek(
  id: string,
  week: number,
  raw: unknown,
  txHash: string | null = null,
): WeekView {
  const value = raw as RawStruct;
  const due = amount(value.due);
  const paid = amount(value.paid);
  return {
    id,
    week,
    wh_total: amount(value.wh_total),
    due,
    paid,
    outstanding: (BigInt(due) - BigInt(paid)).toString(),
    tx_hash: txHash,
  };
}

/** Reads the contract and builds signed invocations. Holds no keys. */
export class StellarService {
  readonly rpc: rpc.Server;
  readonly contract: Contract;
  private viewClient: Promise<contract.Client> | null = null;

  constructor(
    readonly config: PublicConfig,
    rpcServer?: rpc.Server,
  ) {
    if (!config.contractId) throw new Error("CONTRACT_ID is required");
    this.rpc = rpcServer ?? new rpc.Server(config.rpcUrl, { timeout: 45_000 });
    this.contract = new Contract(config.contractId);
  }

  /** Refuses to run against another network or token. Rides out short RPC outages. */
  async verifyStartup(delayMs = 3_000): Promise<void> {
    const [network, token] = await retry(
      () => Promise.all([this.rpc.getNetwork(), this.query<string>("token")]),
      { attempts: 5, delayMs },
    );
    if (network.passphrase !== this.config.networkPassphrase) {
      throw new Error(`RPC passphrase does not match configured ${this.config.network} network`);
    }
    assertDeployedTokenMatches(this.config, token);
  }

  /** Calls a read-only contract function and decodes its result. */
  async query<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
    const client = await this.client();
    const call = await contract.Client.invoke<T>(client, method, args);
    // `call.result` hides contract errors; reading the simulation throws them with their code.
    const { result } = call.simulationData;
    return client.spec.funcResToNative(method, result.retval) as T;
  }

  /** Loads the contract's interface once; `rpc.queryContract` downloads its WASM on every call. */
  private client(): Promise<contract.Client> {
    this.viewClient ??= contract.Client.from({
      contractId: this.config.contractId,
      rpcUrl: this.config.rpcUrl,
      networkPassphrase: this.config.networkPassphrase,
      server: this.rpc,
    }).catch((error: unknown) => {
      this.viewClient = null;
      throw error;
    });
    return this.viewClient;
  }

  /** Like `query`, but null when the entry does not exist, which the views report as InvalidInput. */
  private async optionalQuery<T>(method: string, args: Record<string, unknown>): Promise<T | null> {
    try {
      return await this.query<T>(method, args);
    } catch (error) {
      if (contractErrorCode(error) === CONTRACT_ERRORS.InvalidInput) return null;
      throw error;
    }
  }

  async admins(): Promise<string[]> {
    return (await this.query<unknown[]>("admins")).map(String);
  }

  async owner(): Promise<string> {
    return String(await this.query<unknown>("owner"));
  }

  async loan(id: string): Promise<Loan> {
    return normalizeLoan(id, await this.query("get_loan", { id: BigInt(id) }));
  }

  async position(id: string, lender: string): Promise<ChainPosition | null> {
    const value = await this.optionalQuery("get_position", { id: BigInt(id), lender });
    return value ? normalizePosition(value) : null;
  }

  async claimable(id: string, lender: string): Promise<string> {
    return amount(await this.query("claimable", { lender, id: BigInt(id) }));
  }

  async lenders(id: string): Promise<string[]> {
    return (await this.query<unknown[]>("lenders", { id: BigInt(id) })).map(String);
  }

  async report(id: string, day: number): Promise<ReportView | null> {
    const value = await this.optionalQuery("get_report", { id: BigInt(id), day: BigInt(day) });
    return value ? normalizeReport(id, day, value) : null;
  }

  async week(id: string, week: number): Promise<WeekView | null> {
    const value = await this.optionalQuery("get_week", { id: BigInt(id), week: BigInt(week) });
    return value ? normalizeWeek(id, week, value) : null;
  }

  async loanIds(): Promise<string[]> {
    const count = Number(await this.query<bigint>("loan_count"));
    return Array.from({ length: count }, (_, index) => String(index + 1));
  }

  async activeLoans(): Promise<Loan[]> {
    const loans = await mapConcurrent(await this.loanIds(), VIEW_CONCURRENCY, (id) =>
      this.loan(id),
    );
    return loans.filter((loan) => loan.phase === "Active");
  }

  async loanSnapshot(id: string): Promise<LoanSnapshot> {
    const [loan, lenders] = await Promise.all([this.loan(id), this.lenders(id)]);
    const positions = await mapConcurrent(lenders, VIEW_CONCURRENCY, async (lender) => ({
      lender,
      position: await this.position(id, lender),
    }));
    const snapshot: LoanSnapshot = {
      loan,
      positions: positions.flatMap(({ lender, position }) =>
        position ? [{ lender, position }] : [],
      ),
      reports: [],
      weeks: [],
    };
    if (!loan.first_day) return snapshot;

    const days = daysBetween(loan.first_day, utcDayStart(await this.latestLedgerTime()));
    const reports = await mapConcurrent(days, VIEW_CONCURRENCY, (day) => this.report(id, day));
    snapshot.reports = reports.filter((report) => report !== null);
    const weeks: number[] = [];
    for (let week = weekStart(loan.first_day); week < loan.next_week; week += WEEK_SECONDS) {
      weeks.push(week);
    }
    const invoices = await mapConcurrent(weeks, VIEW_CONCURRENCY, (week) => this.week(id, week));
    snapshot.weeks = invoices.filter((invoice) => invoice !== null);
    return snapshot;
  }

  /** Ledger close time, which is what the contract sees. Never use the server clock instead. */
  async latestLedgerTime(): Promise<number> {
    return Number((await this.rpc.getLatestLedger()).closeTime);
  }

  /** Midnight UTC of the current ledger day. */
  async latestLedgerDay(): Promise<number> {
    return Math.floor((await this.latestLedgerTime()) / DAY_SECONDS) * DAY_SECONDS;
  }

  async nativeBalance(account: string): Promise<string> {
    return (await this.rpc.getAccountEntry(account)).balance.toString();
  }

  async hasTrustline(account: string): Promise<boolean> {
    const asset = new Asset(this.config.token.code, this.config.token.issuer);
    const balance = await this.rpc.getAssetBalance(account, asset, this.config.networkPassphrase);
    return Boolean(balance.balanceEntry?.authorized);
  }

  async signedInvocation(
    keypair: Keypair,
    method: string,
    args: xdr.ScVal[] = [],
  ): Promise<SignedInvocation> {
    const [account, ledgerTime] = await Promise.all([
      this.rpc.getAccount(keypair.publicKey()),
      this.latestLedgerTime(),
    ]);
    const timeBounds = ledgerTime + TRANSACTION_LIFETIME_SECONDS;
    const draft = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimebounds(0, timeBounds)
      .build();
    // Simulated separately from prepareTransaction so that failures carry diagnostic events.
    const simulation = await this.rpc.simulateTransaction(draft);
    if (rpc.Api.isSimulationError(simulation)) {
      const diagnostics = simulation.events.map((event) => event.toXDR("base64")).join("; ");
      throw new Error(
        `${method} simulation failed: ${simulation.error}${diagnostics ? `; ${diagnostics}` : ""}`,
      );
    }
    const transaction = await this.rpc.prepareTransaction(draft);
    transaction.sign(keypair);
    return { transaction, hash: Buffer.from(transaction.hash()).toString("hex"), timeBounds };
  }
}
