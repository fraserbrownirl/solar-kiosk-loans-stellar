import {
  DAY_SECONDS,
  parseToken,
  utcDayStart,
  weekStart,
} from "@solar/shared";
import { Asset, Keypair } from "@stellar/stellar-sdk";

import { address, i128, StellarService, u64 } from "../apps/api/src/chain.js";
import { Database } from "../apps/api/src/db.js";
import { Indexer } from "../apps/api/src/indexer.js";
import { Jobs } from "../apps/api/src/jobs.js";
import { loanWeeks } from "../apps/api/src/repository.js";
import { ReporterQueue } from "../apps/api/src/queue.js";
import { VrmClient } from "../apps/api/src/vrm.js";
import {
  config,
  createSeededLoan,
  guardMainnet,
  invoke,
  loadEnv,
  metadataFor,
  network,
  readEvidence,
  record,
  roleKey,
} from "./lib.js";

loadEnv();
guardMainnet();
const selectedNetwork = network();
const evidence = readEvidence(selectedNetwork);
const selected = config();
selected.contractId = evidence.contractId;
const admin = roleKey("ADMIN");
const reporter = roleKey("REPORTER");
const operator = roleKey("OPERATOR");
const supplier = roleKey("SUPPLIER");
const lenders = [roleKey("LENDER_1"), roleKey("LENDER_2"), roleKey("LENDER_3")];
selected.reporterAddress = reporter.publicKey();
const chain = new StellarService(selected);
await chain.verifyStartup();
const db = new Database(process.env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar");
await db.migrate();
await db.query("UPDATE indexer_state SET cursor = NULL");
const indexer = new Indexer(db, chain);
const queue = new ReporterQueue(db, chain, reporter);
const vrm = new VrmClient({
  mode: selectedNetwork === "mainnet" ? "production" : "demo",
  ...(process.env.VRM_ACCESS_TOKEN ? { accessToken: process.env.VRM_ACCESS_TOKEN } : {}),
});
const jobs = new Jobs(db, chain, vrm, queue, indexer);
let id = process.env.E2E_LOAN_ID ?? "";
if (!id) {
  const created = await createSeededLoan(chain, db, admin, {
    principal: parseToken("5").toString(),
    return_bps: 2500,
    rate_per_kwh: parseToken("0.1").toString(),
    funding_deadline: Math.floor(Date.now() / 1000) + 3600,
    supplier: supplier.publicKey(),
    operator: operator.publicKey(),
    reporter: reporter.publicKey(),
  }, metadataFor("209689", "Stellar end-to-end solar kiosk"));
  id = created.id;
  evidence.loans ??= {};
  evidence.loans[id] = { vrmSiteId: "209689", createTx: created.hash };
  record(evidence, `Create E2E loan #${id}`, created.hash, selected);
}

async function tokenBalance(key: Keypair): Promise<bigint> {
  const result = await chain.rpc.getAssetBalance(
    key.publicKey(),
    new Asset(selected.token.code, selected.token.issuer),
    selected.networkPassphrase,
  );
  return BigInt(result.balanceEntry?.amount ?? "0");
}

const targets = [parseToken("1"), parseToken("2"), parseToken("2")];
let loan = await chain.loan(id);
if (loan.phase === "Funding") {
  for (const [index, lender] of lenders.entries()) {
    const target = targets[index]!;
    const position = await chain.position(id, lender.publicKey());
    const contributed = BigInt(position?.contributed ?? "0");
    if (contributed > target) throw new Error(`Unexpected existing contribution for ${lender.publicKey()}`);
    const needed = target - contributed;
    if (needed > 0n && await tokenBalance(lender) < needed) {
      throw new Error(`${lender.publicKey()} needs ${needed} base units of ${selected.token.code}; fund it with Circle test USDC on testnet`);
    }
    if (needed > 0n) {
      const result = await invoke(chain, lender, "contribute", [address(lender.publicKey()), u64(id), i128(needed)]);
      record(evidence, `Lender ${index + 1} contributes to loan #${id}`, result.hash, selected);
    }
  }
  loan = await chain.loan(id);
}
if (loan.phase === "Funded") {
  if (!await chain.hasTrustline(supplier.publicKey())) throw new Error("Supplier needs the configured token trustline");
  const result = await invoke(chain, admin, "disburse", [u64(id)]);
  record(evidence, `Disburse loan #${id} to supplier`, result.hash, selected);
  loan = await chain.loan(id);
}
let firstDay = loan.first_day;
if (loan.phase === "Disbursed") {
  firstDay = utcDayStart((await chain.latestLedgerTime()) - 14 * DAY_SECONDS);
  const result = await invoke(chain, admin, "activate", [u64(id), u64(firstDay)]);
  record(evidence, `Activate loan #${id} with two-week VRM backfill`, result.hash, selected);
  loan = await chain.loan(id);
}
if (!firstDay) throw new Error("Loan has no activation day");
const firstWeek = weekStart(firstDay);
let invoice = await chain.week(id, firstWeek);
for (let attempt = 0; attempt < 5 && !invoice; attempt += 1) {
  await jobs.runHourly();
  invoice = await chain.week(id, firstWeek);
}
if (!invoice) throw new Error("Backend did not produce the expected VRM invoice");
await indexer.runOnce();
const reportRows = await db.query("SELECT day, tx_hash FROM reports WHERE id = $1 ORDER BY day", [id]);
for (const report of reportRows.rows) {
  if (report.tx_hash) record(evidence, `Submit VRM report for loan #${id}, day ${report.day}`, report.tx_hash, selected);
}
const indexedInvoice = (await loanWeeks(db, id)).find((week) => week.week === firstWeek);
if (!indexedInvoice?.tx_hash) throw new Error("Indexed invoice has no close-week transaction hash");
record(evidence, `Close and invoice week ${firstWeek} for loan #${id}`, indexedInvoice.tx_hash, selected);
loan = await chain.loan(id);
const outstanding = BigInt(loan.total_invoiced) - BigInt(loan.total_paid);
if (outstanding > 0n) {
  if (await tokenBalance(operator) < outstanding) {
    throw new Error(`Operator needs ${outstanding} base units of ${selected.token.code} for repayment`);
  }
  const result = await invoke(chain, operator, "pay", [address(operator.publicKey()), u64(id), i128(outstanding)]);
  record(evidence, `Operator pays ${outstanding} base units for loan #${id}`, result.hash, selected);
}
for (const [index, lender] of lenders.entries()) {
  const claimable = await chain.query<bigint>("claimable", { lender: lender.publicKey(), id: BigInt(id) });
  if (claimable > 0n) {
    const result = await invoke(chain, lender, "claim", [address(lender.publicKey()), u64(id)]);
    record(evidence, `Lender ${index + 1} claims ${claimable} base units for loan #${id}`, result.hash, selected);
  }
}
await indexer.runOnce();
loan = await chain.loan(id);
if (loan.phase !== "Repaid" || loan.total_paid !== loan.total_owed || loan.total_claimed !== loan.total_paid) {
  throw new Error(`E2E invariant failed: ${JSON.stringify(loan)}`);
}
console.log(JSON.stringify({ result: "success", network: selectedNetwork, loanId: id, contractId: selected.contractId, totalPaid: loan.total_paid, totalClaimed: loan.total_claimed }, null, 2));
await db.close();
