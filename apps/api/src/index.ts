import { configFromEnv } from "@solar/shared";
import { Keypair } from "@stellar/stellar-sdk";

import { buildApp } from "./app.js";
import { StellarService } from "./chain.js";
import { Database } from "./db.js";
import { Indexer } from "./indexer.js";
import { Jobs } from "./jobs.js";
import { ReporterQueue } from "./queue.js";
import { VrmClient } from "./vrm.js";

const DEFAULT_PLACEHOLDER_JWT_SECRET = "local-demo-jwt-secret-change-before-production";

const config = configFromEnv(process.env);
const databaseUrl = process.env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar";
const db = new Database(databaseUrl);
await db.migrate();
const chain = new StellarService(config);
await chain.verifyStartup();
const vrmMode = process.env.VRM_MODE ?? (config.network === "mainnet" ? "production" : "demo");
if (config.network === "mainnet" && vrmMode !== "production") {
  throw new Error("Mainnet loans require VRM_MODE=production");
}
const vrm = new VrmClient({
  mode: vrmMode === "production" ? "production" : "demo",
  ...(process.env.VRM_ACCESS_TOKEN ? { accessToken: process.env.VRM_ACCESS_TOKEN } : {}),
  ...(process.env.VRM_BASE_URL ? { baseUrl: process.env.VRM_BASE_URL } : {}),
});
const indexer = new Indexer(db, chain);
let indexing = false;
const index = async () => {
  if (indexing) return;
  indexing = true;
  try {
    await indexer.runOnce();
  } catch (error) {
    app.log.error(error);
  } finally {
    indexing = false;
  }
};

let queue: ReporterQueue | undefined;
let jobs: Jobs | undefined;
if (process.env.JOBS_ENABLED === "true") {
  if (!process.env.REPORTER_SECRET_KEY)
    throw new Error("REPORTER_SECRET_KEY is required when jobs are enabled");
  queue = new ReporterQueue(
    db,
    chain,
    Keypair.fromSecret(process.env.REPORTER_SECRET_KEY),
    BigInt(process.env.MIN_REPORTER_STROOPS ?? "50000000"),
  );
  jobs = new Jobs(db, chain, vrm, queue, indexer, index);
  if (config.reporterAddress !== Keypair.fromSecret(process.env.REPORTER_SECRET_KEY).publicKey()) {
    throw new Error("REPORTER_ADDRESS does not match REPORTER_SECRET_KEY");
  }
}
const jwtSecret = process.env.JWT_SECRET;
const strictSecret = process.env.NODE_ENV === "production" || config.network === "mainnet";
if (
  !jwtSecret ||
  (strictSecret && (jwtSecret.length < 32 || jwtSecret === DEFAULT_PLACEHOLDER_JWT_SECRET))
) {
  throw new Error(
    "JWT_SECRET is required and must be a non-default secret of at least 32 characters in production/mainnet",
  );
}
const app = await buildApp({
  config,
  db,
  chain,
  vrm,
  ...(queue ? { queue } : {}),
  allowedOrigin: process.env.ALLOWED_ORIGIN ?? "http://localhost:5173",
  jwtSecret,
  trustProxy: process.env.TRUST_PROXY === "true",
});

const intervals: NodeJS.Timeout[] = [];
await index();
intervals.push(setInterval(index, 10_000));
if (jobs) {
  let running = false;
  const hourly = async () => {
    if (running) return;
    running = true;
    try {
      await jobs.runHourly();
    } catch (error) {
      app.log.error(error);
    } finally {
      running = false;
    }
  };
  await hourly();
  intervals.push(setInterval(hourly, 3_600_000));
  intervals.push(
    setInterval(() => {
      void jobs.runStorageKeeper().catch((error) => app.log.error(error));
    }, 86_400_000),
  );
}
for (const interval of intervals) interval.unref();
await app.listen({ host: process.env.HOST ?? "0.0.0.0", port: Number(process.env.PORT ?? 3001) });

async function shutdown() {
  for (const interval of intervals) clearInterval(interval);
  await app.close();
  await db.close();
}
process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));
