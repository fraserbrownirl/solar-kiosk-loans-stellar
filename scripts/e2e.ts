import { DAY_SECONDS, parseToken, utcDayStart, weekStart } from "@solar/shared";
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
  deploymentPath,
  guardMainnet,
  invoke,
  loadEnv,
  metadataFor,
  network,
  readEvidence,
  record,
  roleKey,
  saveEvidence,
} from "./lib.js";

function verify(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`E2E verification failed: ${message}`);
}

function milestone(message: string): void {
  console.log(`[e2e] ${message}`);
}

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
const admins = await chain.query<unknown[]>("admins");
verify(
  admins.map(String).includes(admin.publicKey()),
  "configured admin is not authorized on the deployed contract",
);
milestone(`Verified ${selectedNetwork} network, token, and admin on ${selected.contractId}`);

const db = new Database(process.env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar");
await db.migrate();
await db.query("UPDATE indexer_state SET cursor = NULL");
const indexer = new Indexer(db, chain);
const queue = new ReporterQueue(db, chain, reporter);
const vrmSiteId = process.env.E2E_VRM_SITE_ID ?? "209689";
const dataSource = (process.env.E2E_DATA_SOURCE ?? "vrm") as "vrm" | "simulation";
if (dataSource !== "vrm" && dataSource !== "simulation")
  throw new Error("E2E_DATA_SOURCE must be vrm or simulation");
if (dataSource === "simulation" && selectedNetwork !== "testnet")
  throw new Error("Synthetic E2E runs are testnet-only");
const vrm = new VrmClient({
  mode: (process.env.VRM_MODE ?? (selectedNetwork === "mainnet" ? "production" : "demo")) as
    "demo" | "production",
  ...(process.env.VRM_ACCESS_TOKEN ? { accessToken: process.env.VRM_ACCESS_TOKEN } : {}),
});
const jobs = new Jobs(db, chain, vrm, queue, indexer);
const principal = parseToken("5");
const totalOwed = parseToken("6.25");
const ratePerKwh = parseToken(process.env.E2E_RATE_PER_KWH ?? "0.2");
const backfillDays = Number(process.env.E2E_BACKFILL_DAYS ?? "14");
if (!Number.isInteger(backfillDays) || backfillDays < 1 || backfillDays > 60)
  throw new Error("E2E_BACKFILL_DAYS must be an integer between 1 and 60");
const targets = [parseToken("1"), parseToken("2"), parseToken("2")];
const expectedClaims = [parseToken("1.25"), parseToken("2.5"), parseToken("2.5")];
let id = process.env.E2E_LOAN_ID ?? "";
const reusingLoan = Boolean(id);
const simulationProfiles: Record<
  string,
  { display_name: string; town: string; country: string; latitude: number; longitude: number }
> = {
  "1089342": {
    display_name: "Nakuru — Synthetic Solar Kiosk",
    town: "Nakuru",
    country: "Kenya",
    latitude: -0.3031,
    longitude: 36.08,
  },
  "1089340": {
    display_name: "Kogelo — Synthetic Solar Kiosk",
    town: "Kogelo",
    country: "Kenya",
    latitude: -0.14653,
    longitude: 34.12924,
  },
  "1089341": {
    display_name: "Mto wa Mbu — Synthetic Solar Kiosk",
    town: "Mto wa Mbu",
    country: "Tanzania",
    latitude: -3.3767101,
    longitude: 35.8558004,
  },
};
const simulationProfile = simulationProfiles[vrmSiteId];
if (dataSource === "simulation" && !simulationProfile)
  throw new Error(`No simulation metadata profile for VRM site ${vrmSiteId}`);
const metadata = {
  ...metadataFor(vrmSiteId, simulationProfile?.display_name ?? "Stellar end-to-end solar kiosk"),
  ...simulationProfile,
  ...(dataSource === "simulation"
    ? { description: "Synthetic VRM installation used for demonstration; telemetry is simulated." }
    : {}),
  data_source: dataSource,
};
if (!id) {
  const created = await createSeededLoan(
    chain,
    db,
    admin,
    {
      principal: principal.toString(),
      return_bps: 2500,
      rate_per_kwh: ratePerKwh.toString(),
      funding_deadline: Math.floor(Date.now() / 1000) + 3600,
      supplier: supplier.publicKey(),
      operator: operator.publicKey(),
      reporter: reporter.publicKey(),
    },
    metadata,
  );
  id = created.id;
  evidence.loans ??= {};
  evidence.loans[id] = { vrmSiteId, createTx: created.hash, dataSource };
  record(evidence, `Create E2E loan #${id}`, created.hash, selected);
  milestone(`Created loan #${id}: ${selected.explorerUrl}/tx/${created.hash}`);
} else {
  milestone(`Reusing loan #${id} from E2E_LOAN_ID`);
}

async function tokenBalance(key: Keypair): Promise<bigint> {
  const result = await chain.rpc.getAssetBalance(
    key.publicKey(),
    new Asset(selected.token.code, selected.token.issuer),
    selected.networkPassphrase,
  );
  return BigInt(result.balanceEntry?.amount ?? "0");
}

let loan = await chain.loan(id);
verify(loan.terms.principal === principal.toString(), "loan principal is not 5 tokens");
verify(loan.terms.return_bps === 2500, "fixed return is not 25%");
verify(loan.total_owed === totalOwed.toString(), "total owed is not 6.25 tokens");
verify(
  loan.terms.rate_per_kwh === ratePerKwh.toString(),
  "energy rate does not match E2E_RATE_PER_KWH",
);
verify(loan.terms.supplier === supplier.publicKey(), "supplier does not match the configured role");
verify(loan.terms.operator === operator.publicKey(), "operator does not match the configured role");
verify(loan.terms.reporter === reporter.publicKey(), "reporter does not match the configured role");
const supplierBefore = await tokenBalance(supplier);
let disbursedByRun = false;

if (loan.phase === "Funding") {
  for (const [index, lender] of lenders.entries()) {
    const target = targets[index]!;
    const position = await chain.position(id, lender.publicKey());
    const contributed = BigInt(position?.contributed ?? "0");
    if (contributed > target)
      throw new Error(`Unexpected existing contribution for ${lender.publicKey()}`);
    const needed = target - contributed;
    if (needed > 0n && (await tokenBalance(lender)) < needed) {
      throw new Error(
        `${lender.publicKey()} needs ${needed} base units of ${selected.token.code}; fund it with Circle test USDC on testnet`,
      );
    }
    if (needed > 0n) {
      const result = await invoke(chain, lender, "contribute", [
        address(lender.publicKey()),
        u64(id),
        i128(needed),
      ]);
      record(evidence, `Lender ${index + 1} contributes to loan #${id}`, result.hash, selected);
      milestone(
        `Lender ${index + 1} contributed ${needed} base units: ${selected.explorerUrl}/tx/${result.hash}`,
      );
    }
  }
  loan = await chain.loan(id);
}
verify(loan.raised === principal.toString(), "loan was not filled to its exact principal");
if (loan.phase === "Funded") {
  if (!(await chain.hasTrustline(supplier.publicKey())))
    throw new Error("Supplier needs the configured token trustline");
  const result = await invoke(chain, admin, "disburse", [u64(id)]);
  disbursedByRun = true;
  record(evidence, `Disburse loan #${id} to supplier`, result.hash, selected);
  loan = await chain.loan(id);
  milestone(
    `Disbursed ${principal} base units to the supplier: ${selected.explorerUrl}/tx/${result.hash}`,
  );
}
if (disbursedByRun) {
  verify(
    (await tokenBalance(supplier)) - supplierBefore === principal,
    "supplier did not receive exactly the principal",
  );
}
let firstDay = loan.first_day;
if (loan.phase === "Disbursed") {
  firstDay = utcDayStart((await chain.latestLedgerTime()) - backfillDays * DAY_SECONDS);
  const result = await invoke(chain, admin, "activate", [u64(id), u64(firstDay)]);
  record(
    evidence,
    `Activate loan #${id} with ${backfillDays}-day VRM backfill`,
    result.hash,
    selected,
  );
  loan = await chain.loan(id);
  milestone(
    `Activated ${backfillDays}-day VRM backfill: ${selected.explorerUrl}/tx/${result.hash}`,
  );
}
if (!firstDay) throw new Error("Loan has no activation day");
if (reusingLoan) {
  await db.query("DELETE FROM reports WHERE id = $1 AND day < $2", [id, firstDay]);
  await db.query("DELETE FROM weeks WHERE id = $1 AND week < $2", [id, weekStart(firstDay)]);
} else {
  await db.query("DELETE FROM reports WHERE id = $1", [id]);
  await db.query("DELETE FROM weeks WHERE id = $1", [id]);
  await db.query("DELETE FROM positions WHERE id = $1", [id]);
}
await db.transaction(async (client) => {
  await chain.syncLoan(client, id);
});
await indexer.runOnce();
milestone("Rebuilt the loan read model from the current contract");
const firstWeek = weekStart(firstDay);
let invoice = await chain.week(id, firstWeek);
for (let attempt = 0; attempt < 5; attempt += 1) {
  const current = await chain.loan(id);
  if (BigInt(current.total_invoiced) >= totalOwed) break;
  await jobs.runHourly();
}
invoice = await chain.week(id, firstWeek);
if (!invoice) throw new Error("Backend did not produce the expected VRM invoice");
await indexer.runOnce();
const reportRows = await db.query("SELECT * FROM reports WHERE id = $1 ORDER BY day", [id]);
const reportLedgerTime = await chain.latestLedgerTime();
const yesterday = utcDayStart(reportLedgerTime) - DAY_SECONDS;
const possibleDays = Math.max(0, Math.floor((yesterday - firstDay) / DAY_SECONDS) + 1);
verify(reportRows.rows.length > 0, "no VRM reports were produced");
verify(
  reportRows.rows.length <= possibleDays,
  "reports extend beyond the activated UTC date range",
);
let previousDay = firstDay - DAY_SECONDS;
for (const row of reportRows.rows) {
  const reportDay = Number(row.day);
  verify(
    reportDay >= firstDay && reportDay <= yesterday,
    `report day ${row.day} is outside the activated range`,
  );
  verify(reportDay > previousDay, `report day ${row.day} is duplicated or out of sequence`);
  previousDay = reportDay;
  const readings = (row.readings as unknown[]).map(Number);
  verify(readings.length === 24, `day ${row.day} does not have 24 readings`);
  verify(
    readings.every((reading) => Number.isInteger(reading) && reading >= 0),
    `day ${row.day} has invalid Wh readings`,
  );
  const whTotal = readings.reduce((total, reading) => total + BigInt(reading), 0n);
  verify(whTotal > 0n, `day ${row.day} has no measured solar production`);
  verify(
    whTotal.toString() === String(row.wh_total),
    `day ${row.day} database total does not match its readings`,
  );
  verify(Number(row.submitted_at) > 0, `day ${row.day} has no submission timestamp`);
  const onChain = await chain.report(id, reportDay);
  verify(onChain, `day ${row.day} is missing from the contract`);
  verify(
    onChain.wh_total === whTotal.toString(),
    `day ${row.day} contract total does not match the database`,
  );
  verify(
    JSON.stringify(onChain.readings) === JSON.stringify(readings),
    `day ${row.day} contract readings do not match the database`,
  );
  const step = `Submit VRM report for loan #${id}, day ${row.day}`;
  const recorded = evidence.transactions.find((transaction) => transaction.step === step);
  const txHash = (row.tx_hash as string | null) ?? recorded?.hash;
  verify(txHash, `day ${row.day} has no report transaction hash`);
  if (!row.tx_hash)
    await db.query("UPDATE reports SET tx_hash = $3 WHERE id = $1 AND day = $2", [
      id,
      reportDay,
      txHash,
    ]);
  record(evidence, step, txHash, selected);
}
milestone(
  `Verified ${reportRows.rows.length} complete daily VRM reports in PostgreSQL and on Stellar`,
);

const indexedWeeks = await loanWeeks(db, id);
verify(indexedWeeks.length > 0, "no indexed invoices");
for (const week of indexedWeeks) {
  const step = `Close and invoice week ${week.week} for loan #${id}`;
  const recorded = evidence.transactions.find((transaction) => transaction.step === step);
  const txHash = week.tx_hash ?? recorded?.hash;
  verify(txHash, `week ${week.week} has no close-week transaction hash`);
  if (!week.tx_hash)
    await db.query("UPDATE weeks SET tx_hash = $3 WHERE id = $1 AND week = $2", [
      id,
      week.week,
      txHash,
    ]);
  const onChain = await chain.week(id, week.week);
  verify(
    onChain?.due === week.due,
    `week ${week.week} contract invoice does not match the database`,
  );
  record(evidence, step, txHash, selected);
}
milestone(
  `Verified ${indexedWeeks.length} indexed week close${indexedWeeks.length === 1 ? "" : "s"} with transaction links`,
);

loan = await chain.loan(id);
const outstanding = BigInt(loan.total_invoiced) - BigInt(loan.total_paid);
if (outstanding > 0n) {
  if ((await tokenBalance(operator)) < outstanding) {
    throw new Error(
      `Operator needs ${outstanding} base units of ${selected.token.code} for repayment`,
    );
  }
  const result = await invoke(chain, operator, "pay", [
    address(operator.publicKey()),
    u64(id),
    i128(outstanding),
  ]);
  record(
    evidence,
    `Operator pays ${outstanding} base units for loan #${id}`,
    result.hash,
    selected,
  );
  milestone(`Operator paid ${outstanding} base units: ${selected.explorerUrl}/tx/${result.hash}`);
}
for (const [index, lender] of lenders.entries()) {
  const claimable = await chain.query<bigint>("claimable", {
    lender: lender.publicKey(),
    id: BigInt(id),
  });
  if (claimable > 0n) {
    const result = await invoke(chain, lender, "claim", [address(lender.publicKey()), u64(id)]);
    record(
      evidence,
      `Lender ${index + 1} claims ${claimable} base units for loan #${id}`,
      result.hash,
      selected,
    );
    milestone(
      `Lender ${index + 1} claimed ${claimable} base units: ${selected.explorerUrl}/tx/${result.hash}`,
    );
  }
}
await indexer.runOnce();
loan = await chain.loan(id);
verify(loan.phase === "Repaid", `phase is ${loan.phase}, expected Repaid`);
verify(loan.total_paid === loan.total_owed, "total paid does not equal total owed");
verify(loan.total_invoiced === loan.total_owed, "total invoiced does not equal total owed");
verify(loan.total_claimed === loan.total_paid, "total claimed does not equal total paid");
verify(BigInt(loan.total_invoiced) - BigInt(loan.total_paid) === 0n, "loan has arrears");
verify((await chain.lenders(id)).length === 3, "loan does not have exactly three lenders");

const claims: string[] = [];
for (const [index, lender] of lenders.entries()) {
  const position = await chain.position(id, lender.publicKey());
  verify(position, `lender ${index + 1} has no position`);
  verify(
    position.contributed === targets[index]!.toString(),
    `lender ${index + 1} contribution is incorrect`,
  );
  verify(
    position.claimed === expectedClaims[index]!.toString(),
    `lender ${index + 1} claim is incorrect`,
  );
  verify(position.pending_scaled === "0", `lender ${index + 1} has an unclaimed reward remainder`);
  const claimable = await chain.query<bigint>("claimable", {
    lender: lender.publicKey(),
    id: BigInt(id),
  });
  verify(claimable === 0n, `lender ${index + 1} still has ${claimable} base units to claim`);
  const indexedPosition = await db.query(
    "SELECT contributed, claimed FROM positions WHERE id = $1 AND lender = $2",
    [id, lender.publicKey()],
  );
  verify(
    indexedPosition.rows[0]?.contributed === position.contributed,
    `lender ${index + 1} indexed contribution is incorrect`,
  );
  verify(
    indexedPosition.rows[0]?.claimed === position.claimed,
    `lender ${index + 1} indexed claim is incorrect`,
  );
  claims.push(position.claimed);
}
for (const week of await loanWeeks(db, id)) {
  verify(week.outstanding === "0", `week ${week.week} remains unpaid`);
}
milestone("Verified exact contributions, claims, indexed positions, and zero claimable balances");

evidence.verification = {
  loanId: id,
  reportCount: reportRows.rows.length,
  weekCount: indexedWeeks.length,
  contributions: targets.map(String),
  claims,
  totalPaid: loan.total_paid,
  totalClaimed: loan.total_claimed,
  verifiedAt: new Date().toISOString(),
  dataSource,
};
saveEvidence(evidence);
const createTx = evidence.loans?.[id]?.createTx;
console.log(
  JSON.stringify(
    {
      result: "success",
      network: selectedNetwork,
      loanId: id,
      contractId: selected.contractId,
      contractExplorer: `${selected.explorerUrl}/contract/${selected.contractId}`,
      ...(createTx ? { loanExplorer: `${selected.explorerUrl}/tx/${createTx}` } : {}),
      evidenceFile: deploymentPath(selectedNetwork),
      verification: evidence.verification,
    },
    null,
    2,
  ),
);
await db.close();
