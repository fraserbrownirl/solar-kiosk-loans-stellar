import { parseToken } from "@solar/shared";

import { StellarService } from "../apps/api/src/chain.js";
import { Database } from "../apps/api/src/db.js";
import {
  config,
  createSeededLoan,
  loadEnv,
  metadataFor,
  network,
  readEvidence,
  record,
  roleKey,
} from "./lib.js";

loadEnv();
const selectedNetwork = network();
const evidence = readEvidence(selectedNetwork);
const selected = config();
selected.contractId = evidence.contractId;
const admin = roleKey("ADMIN");
const reporter = roleKey("REPORTER");
const operator = roleKey("OPERATOR");
const supplier = roleKey("SUPPLIER");
selected.reporterAddress = reporter.publicKey();
const chain = new StellarService(selected);
await chain.verifyStartup();
const db = new Database(process.env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar");
await db.migrate();
evidence.loans ??= {};
const sites = (process.env.VRM_DEMO_SITES ?? "209689,219742,374891").split(",");
const dataSource = process.env.VRM_DATA_SOURCE ?? "vrm";
if (dataSource !== "vrm" && dataSource !== "simulation")
  throw new Error("VRM_DATA_SOURCE must be vrm or simulation");
for (const siteId of sites) {
  if (
    evidence.transactions.some(
      ({ step }) => step.startsWith("Create seeded loan") && step.endsWith(`VRM site ${siteId}`),
    )
  )
    continue;
  const created = await createSeededLoan(
    chain,
    db,
    admin,
    {
      principal: parseToken(process.env.SEED_PRINCIPAL ?? "5").toString(),
      return_bps: Number(process.env.SEED_RETURN_BPS ?? "1000"),
      rate_per_kwh: parseToken(process.env.SEED_RATE_PER_KWH ?? "0.1").toString(),
      funding_deadline: Math.floor(Date.now() / 1000) + 60 * 86_400,
      supplier: supplier.publicKey(),
      operator: operator.publicKey(),
      reporter: reporter.publicKey(),
    },
    metadataFor(siteId, dataSource),
  );
  evidence.loans[created.id] = {
    vrmSiteId: siteId,
    createTx: created.hash,
    ...(dataSource === "simulation" ? { dataSource } : {}),
  };
  record(
    evidence,
    `Create seeded loan #${created.id} on VRM site ${siteId}`,
    created.hash,
    selected,
  );
  console.log(`Seeded loan #${created.id} on VRM site ${siteId}`);
}
await db.close();
