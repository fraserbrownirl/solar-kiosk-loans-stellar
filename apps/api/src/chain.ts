import {
  assertDeployedTokenMatches,
  DAY_SECONDS,
  daysBetween,
  type Loan,
  type Phase,
  type PublicConfig,
  type ReportView,
  type WeekView,
  weekStart,
} from "@solar/shared";
import {
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  rpc,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import type { PoolClient } from "pg";

export interface ChainPosition {
  contributed: string;
  index: string;
  pending_scaled: string;
  claimed: string;
  refunded: boolean;
}

function text(value: unknown): string {
  return String(value);
}

function amount(value: unknown): string {
  return BigInt(value as string | number | bigint).toString();
}

function timestamp(value: unknown): number {
  return Number(value);
}

function phase(value: unknown): Phase {
  if (typeof value === "string") return value as Phase;
  if (value && typeof value === "object") {
    if ("tag" in value && typeof value.tag === "string") return value.tag as Phase;
    const [name] = Object.keys(value);
    if (name) return name as Phase;
  }
  throw new Error(`Unknown loan phase ${JSON.stringify(value)}`);
}

export function normalizeLoan(id: string, value: Record<string, any>): Loan {
  return {
    id,
    terms: {
      principal: amount(value.terms.principal),
      return_bps: Number(value.terms.return_bps),
      rate_per_kwh: amount(value.terms.rate_per_kwh),
      funding_deadline: timestamp(value.terms.funding_deadline),
      supplier: text(value.terms.supplier),
      operator: text(value.terms.operator),
      reporter: text(value.terms.reporter),
    },
    manager: text(value.manager),
    phase: phase(value.phase),
    raised: amount(value.raised),
    total_owed: amount(value.total_owed),
    first_day: timestamp(value.first_day),
    next_week: timestamp(value.next_week),
    total_invoiced: amount(value.total_invoiced),
    total_paid: amount(value.total_paid),
    total_claimed: amount(value.total_claimed),
    reward_index: amount(value.reward_index),
    reward_remainder: amount(value.reward_remainder),
  };
}

export function normalizePosition(value: Record<string, unknown>): ChainPosition {
  return {
    contributed: amount(value.contributed),
    index: amount(value.index),
    pending_scaled: amount(value.pending_scaled),
    claimed: amount(value.claimed),
    refunded: Boolean(value.refunded),
  };
}

export async function saveLoan(client: PoolClient, loan: Loan): Promise<void> {
  await client.query(
    `INSERT INTO loans (
      id, manager, phase, principal, return_bps, rate_per_kwh, funding_deadline,
      supplier, operator, reporter, raised, total_owed, first_day, next_week,
      total_invoiced, total_paid, total_claimed, reward_index, reward_remainder
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
    ON CONFLICT (id) DO UPDATE SET
      manager = EXCLUDED.manager, phase = EXCLUDED.phase, principal = EXCLUDED.principal,
      return_bps = EXCLUDED.return_bps, rate_per_kwh = EXCLUDED.rate_per_kwh,
      funding_deadline = EXCLUDED.funding_deadline, supplier = EXCLUDED.supplier,
      operator = EXCLUDED.operator, reporter = EXCLUDED.reporter, raised = EXCLUDED.raised,
      total_owed = EXCLUDED.total_owed, first_day = EXCLUDED.first_day,
      next_week = EXCLUDED.next_week, total_invoiced = EXCLUDED.total_invoiced,
      total_paid = EXCLUDED.total_paid, total_claimed = EXCLUDED.total_claimed,
      reward_index = EXCLUDED.reward_index, reward_remainder = EXCLUDED.reward_remainder`,
    [
      loan.id,
      loan.manager,
      loan.phase,
      loan.terms.principal,
      loan.terms.return_bps,
      loan.terms.rate_per_kwh,
      loan.terms.funding_deadline,
      loan.terms.supplier,
      loan.terms.operator,
      loan.terms.reporter,
      loan.raised,
      loan.total_owed,
      loan.first_day,
      loan.next_week,
      loan.total_invoiced,
      loan.total_paid,
      loan.total_claimed,
      loan.reward_index,
      loan.reward_remainder,
    ],
  );
}

export function loanTermsScVal(terms: Loan["terms"]): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("funding_deadline"),
      val: nativeToScVal(BigInt(terms.funding_deadline), { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("operator"),
      val: new Address(terms.operator).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("principal"),
      val: nativeToScVal(BigInt(terms.principal), { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("rate_per_kwh"),
      val: nativeToScVal(BigInt(terms.rate_per_kwh), { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("reporter"),
      val: new Address(terms.reporter).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("return_bps"),
      val: nativeToScVal(terms.return_bps, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("supplier"),
      val: new Address(terms.supplier).toScVal(),
    }),
  ]);
}

export function u64(value: string | number | bigint): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "u64" });
}

export function i128(value: string | bigint): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "i128" });
}

export function address(value: string): xdr.ScVal {
  return new Address(value).toScVal();
}

export function readingsScVal(readings: number[]): xdr.ScVal {
  return xdr.ScVal.scvVec(readings.map((reading) => nativeToScVal(reading, { type: "u32" })));
}

export class StellarService {
  readonly rpc: rpc.Server;
  readonly contract: Contract;

  constructor(
    readonly config: PublicConfig,
    rpcServer?: rpc.Server,
  ) {
    this.rpc = rpcServer ?? new rpc.Server(config.rpcUrl, { timeout: 45_000 });
    this.contract = new Contract(config.contractId);
  }

  async verifyStartup(): Promise<void> {
    if (!this.config.contractId) throw new Error("CONTRACT_ID is required");
    const network = await this.rpc.getNetwork();
    if (network.passphrase !== this.config.networkPassphrase) {
      throw new Error(`RPC passphrase does not match configured ${this.config.network} network`);
    }
    const deployedToken = await this.query<string>("token");
    assertDeployedTokenMatches(this.config, deployedToken);
  }

  async query<T>(method: string, args: Record<string, unknown> | null = null): Promise<T> {
    const { result } = await this.rpc.queryContract<T>(
      this.config.contractId,
      method,
      args,
      this.config.networkPassphrase,
    );
    return result;
  }

  async optionalQuery<T>(method: string, args: Record<string, unknown>): Promise<T | null> {
    try {
      return await this.query<T>(method, args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/Error\(Contract,\s*#4\)|InvalidInput|contract.*#4/i.test(message)) return null;
      throw error;
    }
  }

  async loan(id: string): Promise<Loan> {
    const value = await this.query<Record<string, any>>("get_loan", { id: BigInt(id) });
    return normalizeLoan(id, value);
  }

  async position(id: string, lender: string): Promise<ChainPosition | null> {
    const value = await this.optionalQuery<Record<string, unknown>>("get_position", {
      id: BigInt(id),
      lender,
    });
    return value ? normalizePosition(value) : null;
  }

  async lenders(id: string): Promise<string[]> {
    const value = await this.query<unknown[]>("lenders", { id: BigInt(id) });
    return value.map(text);
  }

  async report(id: string, day: number): Promise<ReportView | null> {
    const value = await this.optionalQuery<Record<string, any>>("get_report", {
      id: BigInt(id),
      day: BigInt(day),
    });
    if (!value) return null;
    return {
      id,
      day,
      readings: value.readings.map(Number),
      wh_total: amount(value.wh_total),
      submitted_at: timestamp(value.submitted_at),
      tx_hash: null,
    };
  }

  async week(id: string, week: number): Promise<WeekView | null> {
    const value = await this.optionalQuery<Record<string, any>>("get_week", {
      id: BigInt(id),
      week: BigInt(week),
    });
    if (!value) return null;
    return {
      id,
      week,
      wh_total: amount(value.wh_total),
      due: amount(value.due),
      paid: amount(value.paid),
      outstanding: (BigInt(value.due) - BigInt(value.paid)).toString(),
      tx_hash: null,
    };
  }

  async loanIds(): Promise<string[]> {
    const count = await this.query<bigint>("loan_count");
    return Array.from({ length: Number(count) }, (_, index) => String(index + 1));
  }

  async latestLedgerTime(): Promise<number> {
    const ledger = await this.rpc.getLatestLedger();
    return Number(ledger.closeTime);
  }

  nativeBalance(addressValue: string): Promise<string> {
    return this.rpc.getAccountEntry(addressValue).then((entry) => entry.balance.toString());
  }

  async hasTrustline(addressValue: string): Promise<boolean> {
    const asset = new Asset(this.config.token.code, this.config.token.issuer);
    const balance = await this.rpc.getAssetBalance(
      addressValue,
      asset,
      this.config.networkPassphrase,
    );
    return Boolean(balance.balanceEntry?.authorized);
  }

  async prepareInvocation(
    sourceAddress: string,
    method: string,
    args: xdr.ScVal[] = [],
  ): Promise<Transaction> {
    const [account, ledgerTime] = await Promise.all([
      this.rpc.getAccount(sourceAddress),
      this.latestLedgerTime(),
    ]);
    const transaction = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimebounds(0, ledgerTime + 300)
      .build();
    const simulation = await this.rpc.simulateTransaction(transaction);
    if (rpc.Api.isSimulationError(simulation)) {
      const diagnostics = simulation.events.map((event) => event.toXDR("base64")).join("; ");
      throw new Error(
        `${method} simulation failed: ${simulation.error}${diagnostics ? `; ${diagnostics}` : ""}`,
      );
    }
    return this.rpc.prepareTransaction(transaction);
  }

  async signedInvocation(
    keypair: Keypair,
    method: string,
    args: xdr.ScVal[] = [],
  ): Promise<{ transaction: Transaction; hash: string; timeBounds: number }> {
    const transaction = await this.prepareInvocation(keypair.publicKey(), method, args);
    const timeBounds = Number(transaction.timeBounds?.maxTime ?? 0);
    transaction.sign(keypair);
    return { transaction, hash: Buffer.from(transaction.hash()).toString("hex"), timeBounds };
  }

  async syncLoan(client: PoolClient, id: string, ledgerTime?: number): Promise<void> {
    const loan = await this.loan(id);
    await saveLoan(client, loan);
    const lenders = await this.lenders(id);
    for (const lender of lenders) {
      const position = await this.position(id, lender);
      if (!position) continue;
      await client.query(
        `INSERT INTO positions (id, lender, contributed, claimed, refunded) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id, lender) DO UPDATE SET contributed = EXCLUDED.contributed,
           claimed = EXCLUDED.claimed, refunded = EXCLUDED.refunded`,
        [id, lender, position.contributed, position.claimed, position.refunded],
      );
    }
    if (loan.first_day) {
      const now = ledgerTime ?? (await this.latestLedgerTime());
      const days = daysBetween(loan.first_day, Math.floor(now / DAY_SECONDS) * DAY_SECONDS);
      for (const day of days) {
        const report = await this.report(id, day);
        if (report) await saveReport(client, report);
      }
      const firstWeek = weekStart(loan.first_day);
      for (let week = firstWeek; week < loan.next_week; week += 604_800) {
        const invoice = await this.week(id, week);
        if (invoice) await saveWeek(client, invoice);
      }
    }
  }
}

export async function saveReport(client: PoolClient, report: ReportView): Promise<void> {
  await client.query(
    `INSERT INTO reports (id, day, readings, wh_total, submitted_at, tx_hash)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (id, day) DO UPDATE SET readings = EXCLUDED.readings,
       wh_total = EXCLUDED.wh_total, submitted_at = EXCLUDED.submitted_at,
       tx_hash = COALESCE(EXCLUDED.tx_hash, reports.tx_hash)`,
    [
      report.id,
      report.day,
      JSON.stringify(report.readings),
      report.wh_total,
      report.submitted_at,
      report.tx_hash,
    ],
  );
}

export async function saveWeek(client: PoolClient, week: WeekView): Promise<void> {
  await client.query(
    `INSERT INTO weeks (id, week, wh_total, due, paid, tx_hash)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (id, week) DO UPDATE SET wh_total = EXCLUDED.wh_total,
       due = EXCLUDED.due, paid = EXCLUDED.paid,
       tx_hash = COALESCE(EXCLUDED.tx_hash, weeks.tx_hash)`,
    [week.id, week.week, week.wh_total, week.due, week.paid, week.tx_hash],
  );
}
