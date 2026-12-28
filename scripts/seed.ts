import { parseToken } from "@solar/shared";

import { StellarService } from "../apps/api/src/chain.js";
import { Database } from "../apps/api/src/db.js";
import {
  config,
  createSeededLoan,
  guardMainnet,
  loadEnv,
  network,
  readEvidence,
  roleKey,
} from "./lib.js";
import { metadataFor, parseDataSource } from "./metadata.js";

const FUNDING_WINDOW = 60 * 86_400;

loadEnv();
guardMainnet();
const evidence = readEvidence(network());
const admin = roleKey("ADMIN");
const reporter = roleKey("REPORTER").publicKey();
const operator = roleKey("OPERATOR").publicKey();
const supplier = roleKey("SUPPLIER").publicKey();
const chain = new StellarService({
  ...config(),
  contractId: evidence.contractId,
  reporterAddress: reporter,
});
await chain.verifyStartup();

const db = new Database(process.env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar");
await db.migrate();
const sites = (process.env.VRM_DEMO_SITES ?? "209689,219742,374891").split(",");
const dataSource = parseDataSource("VRM_DATA_SOURCE", process.env.VRM_DATA_SOURCE);
for (const siteId of sites) {
  const seeded = evidence.transactions.some(
    ({ step }) => step.startsWith("Create seeded loan") && step.endsWith(`VRM site ${siteId}`),
  );
  if (seeded) continue;
  const { id } = await createSeededLoan(
    { chain, db, admin, evidence },
    (loanId) => `Create seeded loan #${loanId} on VRM site ${siteId}`,
    {
      principal: parseToken(process.env.SEED_PRINCIPAL ?? "5").toString(),
      return_bps: Number(process.env.SEED_RETURN_BPS ?? "1000"),
      rate_per_kwh: parseToken(process.env.SEED_RATE_PER_KWH ?? "0.1").toString(),
      funding_deadline: Math.floor(Date.now() / 1000) + FUNDING_WINDOW,
      supplier,
      operator,
      reporter,
    },
    metadataFor(siteId, dataSource),
  );
  console.log(`Seeded loan #${id} on VRM site ${siteId}`);
}
await db.close();
