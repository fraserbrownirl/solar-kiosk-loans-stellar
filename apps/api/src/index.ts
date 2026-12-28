import { configFromEnv } from "@solar/shared";
import { Keypair } from "@stellar/stellar-sdk";

import { buildApp } from "./app.js";
import { StellarService } from "./chain.js";
import { Database } from "./db.js";
import { Indexer } from "./indexer.js";
import { Jobs } from "./jobs.js";
import { applyPublishedMetadata } from "./published-metadata.js";
import { ReporterQueue } from "./queue.js";
import { StorageKeeper } from "./storage-keeper.js";
import { VrmClient } from "./vrm.js";

const PLACEHOLDER_JWT_SECRET = "local-demo-jwt-secret-change-before-production";
const INDEX_INTERVAL = 10_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const env = process.env;
const config = configFromEnv(env);

function jwtSecret(): string {
  const secret = env.JWT_SECRET;
  const strict = env.NODE_ENV === "production" || config.network === "mainnet";
  if (!secret || (strict && (secret.length < 32 || secret === PLACEHOLDER_JWT_SECRET))) {
    throw new Error(
      "JWT_SECRET is required and must be a non-default secret of at least 32 characters in production/mainnet",
    );
  }
  return secret;
}

function vrmClient(): VrmClient {
  const mode = env.VRM_MODE ?? (config.network === "mainnet" ? "production" : "demo");
  if (config.network === "mainnet" && mode !== "production") {
    throw new Error("Mainnet loans require VRM_MODE=production");
  }
  return new VrmClient({
    mode: mode === "production" ? "production" : "demo",
    ...(env.VRM_ACCESS_TOKEN ? { accessToken: env.VRM_ACCESS_TOKEN } : {}),
    ...(env.VRM_BASE_URL ? { baseUrl: env.VRM_BASE_URL } : {}),
  });
}

function reporterKey(): Keypair | null {
  if (env.JOBS_ENABLED !== "true") return null;
  if (!env.REPORTER_SECRET_KEY) {
    throw new Error("REPORTER_SECRET_KEY is required when jobs are enabled");
  }
  const key = Keypair.fromSecret(env.REPORTER_SECRET_KEY);
  if (config.reporterAddress !== key.publicKey()) {
    throw new Error("REPORTER_ADDRESS does not match REPORTER_SECRET_KEY");
  }
  return key;
}

const secret = jwtSecret();
const vrm = vrmClient();
const reporter = reporterKey();
const chain = new StellarService(config);
await chain.verifyStartup();

const db = new Database(env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar");
await db.migrate();
const indexer = new Indexer(db, chain);
await indexer.claimDatabase();
const queue = reporter
  ? new ReporterQueue(db, chain, reporter, BigInt(env.MIN_REPORTER_STROOPS ?? "50000000"))
  : undefined;

let ready = false;
const app = await buildApp({
  config,
  db,
  chain,
  vrm,
  ...(queue ? { queue } : {}),
  allowedOrigin: env.ALLOWED_ORIGIN ?? "http://localhost:5173",
  jwtSecret: secret,
  trustProxy: env.TRUST_PROXY === "true",
  isReady: () => ready,
});

const timers: NodeJS.Timeout[] = [];
/** Runs a task now and then on an interval, logging failures and never overlapping itself. */
async function repeat(interval: number, task: () => Promise<unknown>): Promise<void> {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await task();
    } catch (error) {
      app.log.error(error);
    } finally {
      running = false;
    }
  };
  timers.push(setInterval(() => void run(), interval));
  await run();
}

let indexing: Promise<void> | null = null;
/** Joins a run already in progress, so jobs and the timer never index concurrently. */
function index(): Promise<void> {
  indexing ??= (async () => {
    await indexer.runOnce();
    if (!ready) await applyPublishedMetadata(db, config.network, config.contractId);
    ready = true;
  })().finally(() => {
    indexing = null;
  });
  return indexing;
}

async function shutdown(): Promise<void> {
  for (const timer of timers) clearInterval(timer);
  await app.close();
  await db.close();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());

// Listen first: the initial index and report backfill can take minutes.
await app.listen({ host: env.HOST ?? "0.0.0.0", port: Number(env.PORT ?? 3001) });
await repeat(INDEX_INTERVAL, index);
if (queue) {
  const jobs = new Jobs(db, chain, vrm, queue, index);
  const keeper = new StorageKeeper(chain, queue);
  await repeat(HOUR, () => jobs.runHourly());
  await repeat(DAY, () => keeper.run());
}
