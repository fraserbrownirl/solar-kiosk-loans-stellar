/**
 * Runs one loan through its whole life on a live network, using the real backend reporter and
 * closer, and checks the result on-chain and in PostgreSQL. Every step can be resumed: rerun with
 * E2E_LOAN_ID after a failure and completed steps are skipped.
 */
import {
  address,
  DAY_SECONDS,
  i128,
  type Loan,
  MAX_BACKFILL_SECONDS,
  parseToken,
  type ReportView,
  u64,
  utcDayStart,
  type WeekView,
} from "@solar/shared";
import { Asset, type Keypair, type xdr } from "@stellar/stellar-sdk";

import { StellarService } from "../apps/api/src/chain.js";
import { Database } from "../apps/api/src/db.js";
import { Indexer } from "../apps/api/src/indexer.js";
import { Jobs } from "../apps/api/src/jobs.js";
import { ReporterQueue } from "../apps/api/src/queue.js";
import { loanReports, loanWeeks } from "../apps/api/src/repository.js";
import { VrmClient } from "../apps/api/src/vrm.js";
import {
  config,
  createSeededLoan,
  deploymentPath,
  guardMainnet,
  invoke,
  loadEnv,
  network,
  readEvidence,
  record,
  roleKey,
  saveEvidence,
} from "./lib.js";
import { metadataFor, parseDataSource } from "./metadata.js";

const PRINCIPAL = parseToken("5");
const CONTRIBUTIONS = ["1", "2", "2"].map(parseToken);
const MAX_BACKFILL_DAYS = MAX_BACKFILL_SECONDS / DAY_SECONDS;

function verify(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`E2E verification failed: ${message}`);
}

function milestone(message: string): void {
  console.log(`[e2e] ${message}`);
}

loadEnv();
guardMainnet();
const selectedNetwork = network();
const ratePerKwh = parseToken(process.env.E2E_RATE_PER_KWH ?? "0.2");
const backfillDays = Number(process.env.E2E_BACKFILL_DAYS ?? "14");
if (!Number.isInteger(backfillDays) || backfillDays < 1 || backfillDays > MAX_BACKFILL_DAYS) {
  throw new Error(`E2E_BACKFILL_DAYS must be an integer between 1 and ${MAX_BACKFILL_DAYS}`);
}
const returnBps = Number(process.env.E2E_RETURN_BPS ?? "1000");
if (!Number.isInteger(returnBps) || returnBps < 0 || returnBps > 10_000) {
  throw new Error("E2E_RETURN_BPS must be an integer between 0 and 10000");
}
const vrmSiteId = process.env.E2E_VRM_SITE_ID ?? "209689";
const dataSource = parseDataSource("E2E_DATA_SOURCE", process.env.E2E_DATA_SOURCE);
if (dataSource === "simulation" && selectedNetwork !== "testnet") {
  throw new Error("Synthetic E2E runs are testnet-only");
}

const admin = roleKey("ADMIN");
const reporter = roleKey("REPORTER");
const operator = roleKey("OPERATOR");
const supplier = roleKey("SUPPLIER");
const lenders = ["LENDER_1", "LENDER_2", "LENDER_3"].map((role, index) => ({
  key: roleKey(role),
  contribution: CONTRIBUTIONS[index]!,
}));

const evidence = readEvidence(selectedNetwork);
const chain = new StellarService({
  ...config(),
  contractId: evidence.contractId,
  reporterAddress: reporter.publicKey(),
});
const { token, explorerUrl, networkPassphrase } = chain.config;
const db = new Database(process.env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar");
const indexer = new Indexer(db, chain);
const queue = new ReporterQueue(db, chain, reporter);
const vrmMode = process.env.VRM_MODE ?? (selectedNetwork === "mainnet" ? "production" : "demo");
const vrm = new VrmClient({
  mode: vrmMode === "production" ? "production" : "demo",
  ...(process.env.VRM_ACCESS_TOKEN ? { accessToken: process.env.VRM_ACCESS_TOKEN } : {}),
});
const jobs = new Jobs(db, chain, vrm, queue, () => indexer.runOnce());

async function send(
  step: string,
  signer: Keypair,
  method: string,
  args: xdr.ScVal[],
): Promise<void> {
  const { hash } = await invoke(chain, signer, method, args);
  record(evidence, step, hash, chain.config);
  milestone(`${step}: ${explorerUrl}/tx/${hash}`);
}

async function tokenBalance(key: Keypair): Promise<bigint> {
  const asset = new Asset(token.code, token.issuer);
  const result = await chain.rpc.getAssetBalance(key.publicKey(), asset, networkPassphrase);
  return BigInt(result.balanceEntry?.amount ?? "0");
}

/** The indexed transaction, or the one recorded by an earlier run if RPC no longer has the event. */
function evidenceHash(step: string, indexed: string | null): string {
  const recorded = evidence.transactions.find((transaction) => transaction.step === step);
  const hash = indexed ?? recorded?.hash;
  verify(hash, `no transaction hash for "${step}"`);
  return hash;
}

async function verifyDeployment(): Promise<void> {
  await chain.verifyStartup();
  verify(
    (await chain.admins()).includes(admin.publicKey()),
    "configured admin is not authorized on the deployed contract",
  );
  milestone(`Verified ${selectedNetwork} network, token, and admin on ${evidence.contractId}`);
}

async function openLoan(): Promise<string> {
  const existing = process.env.E2E_LOAN_ID;
  if (existing) {
    milestone(`Reusing loan #${existing} from E2E_LOAN_ID`);
    return existing;
  }
  const { id, hash } = await createSeededLoan(
    { chain, db, admin, evidence },
    (loanId) => `Create E2E loan #${loanId}`,
    {
      principal: PRINCIPAL.toString(),
      return_bps: returnBps,
      rate_per_kwh: ratePerKwh.toString(),
      funding_deadline: Math.floor(Date.now() / 1000) + 3600,
      supplier: supplier.publicKey(),
      operator: operator.publicKey(),
      reporter: reporter.publicKey(),
    },
    metadataFor(vrmSiteId, dataSource),
  );
  milestone(`Created loan #${id}: ${explorerUrl}/tx/${hash}`);
  return id;
}

/** A loan reused through E2E_LOAN_ID keeps the return it was created with. */
function withReturn(amount: bigint, loan: Loan): bigint {
  return (amount * BigInt(10_000 + loan.terms.return_bps)) / 10_000n;
}

async function verifyTerms(id: string): Promise<void> {
  const loan = await chain.loan(id);
  const { terms, total_owed } = loan;
  verify(terms.principal === PRINCIPAL.toString(), "loan principal is not 5 tokens");
  verify(
    process.env.E2E_LOAN_ID || terms.return_bps === returnBps,
    "fixed return does not match E2E_RETURN_BPS",
  );
  verify(
    total_owed === withReturn(PRINCIPAL, loan).toString(),
    "total owed is not the principal plus the fixed return",
  );
  verify(terms.rate_per_kwh === ratePerKwh.toString(), "rate does not match E2E_RATE_PER_KWH");
  verify(terms.supplier === supplier.publicKey(), "supplier does not match the configured role");
  verify(terms.operator === operator.publicKey(), "operator does not match the configured role");
  verify(terms.reporter === reporter.publicKey(), "reporter does not match the configured role");
}

async function fund(id: string): Promise<void> {
  if ((await chain.loan(id)).phase !== "Funding") return;
  for (const [index, { key, contribution }] of lenders.entries()) {
    const lender = key.publicKey();
    const contributed = BigInt((await chain.position(id, lender))?.contributed ?? "0");
    const needed = contribution - contributed;
    verify(needed >= 0n, `${lender} has already contributed more than planned`);
    if (needed === 0n) continue;
    if ((await tokenBalance(key)) < needed) {
      throw new Error(
        `${lender} needs ${needed} base units of ${token.code}; on testnet, use the Circle faucet`,
      );
    }
    await send(`Lender ${index + 1} contributes to loan #${id}`, key, "contribute", [
      address(lender),
      u64(id),
      i128(needed),
    ]);
  }
  verify((await chain.loan(id)).phase === "Funded", "loan was not filled to its exact principal");
}

async function disburse(id: string): Promise<void> {
  if ((await chain.loan(id)).phase !== "Funded") return;
  if (!(await chain.hasTrustline(supplier.publicKey()))) {
    throw new Error("Supplier needs the configured token trustline");
  }
  const before = await tokenBalance(supplier);
  await send(`Disburse loan #${id} to supplier`, admin, "disburse", [u64(id)]);
  verify(
    (await tokenBalance(supplier)) - before === PRINCIPAL,
    "supplier did not receive exactly the principal",
  );
}

async function activate(id: string): Promise<void> {
  if ((await chain.loan(id)).phase !== "Disbursed") return;
  const firstDay = (await chain.latestLedgerDay()) - backfillDays * DAY_SECONDS;
  await send(`Activate loan #${id} with ${backfillDays}-day VRM backfill`, admin, "activate", [
    u64(id),
    u64(firstDay),
  ]);
}

/** Lets the backend report every day and invoice every finished week. */
async function runBackend(id: string): Promise<void> {
  await indexer.runOnce();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { total_invoiced, total_owed } = await chain.loan(id);
    if (total_invoiced === total_owed) break;
    await jobs.runHourly();
  }
  await indexer.runOnce();
}

async function verifyReports(id: string, firstDay: number): Promise<ReportView[]> {
  const reports = (await loanReports(db, id)).reverse();
  const yesterday = utcDayStart(await chain.latestLedgerTime()) - DAY_SECONDS;
  verify(reports.length > 0, "no VRM reports were produced");
  for (const report of reports) {
    const { day, readings } = report;
    verify(day >= firstDay && day <= yesterday, `day ${day} is outside the activated range`);
    verify(readings.length === 24, `day ${day} does not have 24 readings`);
    const total = readings.reduce((sum, reading) => sum + BigInt(reading), 0n);
    verify(total > 0n, `day ${day} has no measured solar production`);
    verify(total.toString() === report.wh_total, `day ${day} total does not match its readings`);
    const onChain = await chain.report(id, day);
    verify(onChain, `day ${day} is missing from the contract`);
    verify(
      String(onChain.readings) === String(readings) && onChain.wh_total === report.wh_total,
      `day ${day} on-chain readings do not match the database`,
    );
    const step = `Submit VRM report for loan #${id}, day ${day}`;
    record(evidence, step, evidenceHash(step, report.tx_hash), chain.config);
  }
  milestone(`Verified ${reports.length} daily VRM reports in PostgreSQL and on Stellar`);
  return reports;
}

async function verifyWeeks(id: string): Promise<WeekView[]> {
  const weeks = await loanWeeks(db, id);
  verify(weeks.length > 0, "the backend produced no invoice");
  for (const week of weeks) {
    const onChain = await chain.week(id, week.week);
    verify(onChain?.due === week.due, `week ${week.week} invoice does not match the database`);
    const step = `Close and invoice week ${week.week} for loan #${id}`;
    record(evidence, step, evidenceHash(step, week.tx_hash), chain.config);
  }
  milestone(`Verified ${weeks.length} invoiced week(s) with transaction links`);
  return weeks;
}

async function repay(id: string): Promise<void> {
  const loan = await chain.loan(id);
  const outstanding = BigInt(loan.total_invoiced) - BigInt(loan.total_paid);
  if (outstanding === 0n) return;
  if ((await tokenBalance(operator)) < outstanding) {
    throw new Error(`Operator needs ${outstanding} base units of ${token.code} for repayment`);
  }
  await send(`Operator pays ${outstanding} base units for loan #${id}`, operator, "pay", [
    address(operator.publicKey()),
    u64(id),
    i128(outstanding),
  ]);
}

async function claim(id: string): Promise<void> {
  for (const [index, { key }] of lenders.entries()) {
    const claimable = await chain.claimable(id, key.publicKey());
    if (claimable === "0") continue;
    const step = `Lender ${index + 1} claims ${claimable} base units for loan #${id}`;
    await send(step, key, "claim", [address(key.publicKey()), u64(id)]);
  }
}

async function verifySettlement(id: string): Promise<Loan> {
  await indexer.runOnce();
  const loan = await chain.loan(id);
  verify(loan.phase === "Repaid", `phase is ${loan.phase}, expected Repaid`);
  verify(loan.total_invoiced === loan.total_owed, "total invoiced does not equal total owed");
  verify(loan.total_paid === loan.total_owed, "total paid does not equal total owed");
  verify(loan.total_claimed === loan.total_paid, "total claimed does not equal total paid");
  verify((await chain.lenders(id)).length === lenders.length, "unexpected number of lenders");
  for (const [index, { key, contribution }] of lenders.entries()) {
    const name = `lender ${index + 1}`;
    const position = await chain.position(id, key.publicKey());
    verify(position, `${name} has no position`);
    verify(position.contributed === contribution.toString(), `${name} contribution is incorrect`);
    verify(
      position.claimed === withReturn(contribution, loan).toString(),
      `${name} claim is incorrect`,
    );
    verify(position.pending_scaled === "0", `${name} has an unclaimed remainder`);
    const { rows } = await db.query<{ contributed: string; claimed: string }>(
      "SELECT contributed, claimed FROM positions WHERE id = $1 AND lender = $2",
      [id, key.publicKey()],
    );
    verify(
      rows[0]?.contributed === position.contributed && rows[0].claimed === position.claimed,
      `${name} indexed position does not match the contract`,
    );
  }
  for (const week of await loanWeeks(db, id)) {
    verify(week.outstanding === "0", `week ${week.week} remains unpaid`);
  }
  milestone("Verified exact contributions, claims, and indexed positions");
  return loan;
}

await verifyDeployment();
await db.migrate();
await indexer.claimDatabase();
const id = await openLoan();
await verifyTerms(id);
await fund(id);
await disburse(id);
await activate(id);
const { first_day: firstDay } = await chain.loan(id);
verify(firstDay > 0, "loan was never activated");
await runBackend(id);
const reports = await verifyReports(id, firstDay);
const weeks = await verifyWeeks(id);
await repay(id);
await claim(id);
const settled = await verifySettlement(id);

evidence.verification = {
  loanId: id,
  reportCount: reports.length,
  weekCount: weeks.length,
  principal: PRINCIPAL.toString(),
  returnBps: settled.terms.return_bps,
  contributions: lenders.map(({ contribution }) => contribution.toString()),
  claims: lenders.map(({ contribution }) => withReturn(contribution, settled).toString()),
  totalPaid: settled.total_paid,
  totalClaimed: settled.total_claimed,
  verifiedAt: new Date().toISOString(),
  dataSource: evidence.loans?.[id]?.dataSource ?? "vrm",
};
saveEvidence(evidence);
console.log(
  JSON.stringify(
    {
      result: "success",
      network: selectedNetwork,
      loanId: id,
      contractExplorer: `${explorerUrl}/contract/${evidence.contractId}`,
      evidenceFile: deploymentPath(selectedNetwork),
      verification: evidence.verification,
    },
    null,
    2,
  ),
);
await db.close();
