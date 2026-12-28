import { randomUUID } from "node:crypto";

import fastifyCors from "@fastify/cors";
import fastifyJwt from "@fastify/jwt";
import fastifyRateLimit from "@fastify/rate-limit";
import fastifySwagger from "@fastify/swagger";
import fastifySwaggerUi from "@fastify/swagger-ui";
import {
  assertUtcMidnight,
  type LoanMetadataInput,
  type PublicConfig,
  weekStart,
} from "@solar/shared";
import { Keypair } from "@stellar/stellar-sdk";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";

import type { StellarService } from "./chain.js";
import type { Database } from "./db.js";
import {
  getLoan,
  lenderPositions,
  listLoans,
  loanReports,
  loanWeeks,
  operatorLoans,
  reporterFailures,
  saveMetadata,
} from "./repository.js";
import type { ReporterQueue } from "./queue.js";
import type { VrmClient } from "./vrm.js";
import { mapConcurrent } from "./reporting.js";

export interface AppOptions {
  config: PublicConfig;
  db: Database;
  chain: StellarService;
  vrm: VrmClient;
  queue?: ReporterQueue;
  allowedOrigin: string;
  jwtSecret: string;
  trustProxy?: boolean;
}

function assertValidLoanId(id: string): string {
  if (!/^\d+$/.test(id)) {
    const error = new Error("Loan ID must be a non-negative integer") as Error & {
      statusCode: number;
    };
    error.statusCode = 400;
    throw error;
  }
  return id;
}

function assertValidPhotoUrl(photoUrl: string): void {
  if (!photoUrl) return;
  if (/[\s"'()\\<>]/.test(photoUrl)) {
    const error = new Error("photo_url contains disallowed characters") as Error & {
      statusCode: number;
    };
    error.statusCode = 400;
    throw error;
  }
  let parsed: URL;
  try {
    parsed = new URL(photoUrl);
  } catch {
    const error = new Error("photo_url must be a valid http(s) URL") as Error & {
      statusCode: number;
    };
    error.statusCode = 400;
    throw error;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    const error = new Error("photo_url must use http or https") as Error & { statusCode: number };
    error.statusCode = 400;
    throw error;
  }
}

function requiredMetadata(body: Partial<LoanMetadataInput>): LoanMetadataInput {
  const fields = [
    "display_name",
    "operator_name",
    "town",
    "country",
    "description",
    "photo_url",
    "kit_description",
    "vrm_site_id",
  ] as const;
  for (const field of fields) {
    if (typeof body[field] !== "string") {
      const error = new Error(`${field} is required`) as Error & { statusCode: number };
      error.statusCode = 400;
      throw error;
    }
  }
  assertValidPhotoUrl(body.photo_url!);
  if (
    body.data_source !== undefined &&
    body.data_source !== "vrm" &&
    body.data_source !== "simulation"
  ) {
    const error = new Error("data_source must be vrm or simulation") as Error & {
      statusCode: number;
    };
    error.statusCode = 400;
    throw error;
  }
  if (
    body.latitude !== undefined &&
    (!Number.isFinite(body.latitude) || body.latitude < -90 || body.latitude > 90)
  ) {
    const error = new Error("latitude must be between -90 and 90") as Error & {
      statusCode: number;
    };
    error.statusCode = 400;
    throw error;
  }
  if (
    body.longitude !== undefined &&
    (!Number.isFinite(body.longitude) || body.longitude < -180 || body.longitude > 180)
  ) {
    const error = new Error("longitude must be between -180 and 180") as Error & {
      statusCode: number;
    };
    error.statusCode = 400;
    throw error;
  }
  return body as LoanMetadataInput;
}

export async function buildApp(options: AppOptions) {
  const { config, db, chain, vrm, queue } = options;
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? "info" },
    ...(options.trustProxy ? { trustProxy: true } : {}),
  });
  await app.register(fastifyCors, {
    origin: options.allowedOrigin === "*" ? true : options.allowedOrigin,
  });
  await app.register(fastifyJwt, { secret: options.jwtSecret });
  await app.register(fastifyRateLimit, { max: 300, timeWindow: "1 minute" });
  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: "Solar kiosk loans API",
        version: "1.0.0",
        description: "VRM-driven solar kiosk loans on Stellar",
      },
      components: {
        securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      },
    },
  });
  await app.register(fastifySwaggerUi, { routePrefix: "/docs" });

  const adminWallets = new WeakMap<FastifyRequest, string>();
  const requireAdmin = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const payload = await request.jwtVerify<{ sub: string }>();
      const admins = await chain.query<unknown[]>("admins");
      if (!admins.map(String).includes(payload.sub)) {
        return await reply.code(403).send({ error: "Wallet is not a current contract admin" });
      }
      adminWallets.set(request, payload.sub);
    } catch {
      return await reply.code(401).send({ error: "Unauthorized" });
    }
  };
  const authRateLimit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  app.get("/openapi.json", async () => app.swagger());
  app.get("/config", async () => config);
  app.get("/health", async () => {
    const [database, rpcHealth, vrmHealth] = await Promise.all([
      db.healthy(),
      chain.rpc
        .getHealth()
        .then(() => "healthy")
        .catch(() => "unavailable"),
      vrm.healthy().then((healthy) => (healthy ? "healthy" : "unavailable")),
    ]);
    return {
      service: "solar-kiosk-api",
      database: database ? "healthy" : "unavailable",
      rpc: rpcHealth,
      vrm: vrmHealth,
      network: config.network,
      token: config.token.code,
    };
  });

  app.get("/loans", async () => listLoans(db));
  app.get<{ Params: { id: string } }>("/loans/:id", async (request, reply) => {
    const id = assertValidLoanId(request.params.id);
    const loan = await getLoan(db, id);
    return loan ?? reply.code(404).send({ error: "Loan not found" });
  });
  app.get<{ Params: { id: string } }>("/loans/:id/reports", async (request) =>
    loanReports(db, assertValidLoanId(request.params.id)),
  );
  app.get<{ Params: { id: string } }>("/loans/:id/weeks", async (request) =>
    loanWeeks(db, assertValidLoanId(request.params.id)),
  );
  app.get<{ Params: { id: string }; Querystring: { from: string; to: string } }>(
    "/loans/:id/energy",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const id = assertValidLoanId(request.params.id);
      const loan = await getLoan(db, id);
      if (!loan) return reply.code(404).send({ error: "Loan not found" });
      const from = Number(request.query.from);
      const to = Number(request.query.to);
      if (
        !Number.isSafeInteger(from) ||
        !Number.isSafeInteger(to) ||
        from >= to ||
        to - from > 31_622_400
      ) {
        return reply
          .code(400)
          .send({ error: "A valid from/to range of at most one year is required" });
      }
      return vrm.energy(loan.vrm_site_id, from, to);
    },
  );
  // Lets anyone compare a signed report with what Victron shows for the same UTC day.
  app.get<{ Params: { id: string; day: string } }>(
    "/loans/:id/victron/:day",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const loan = await getLoan(db, assertValidLoanId(request.params.id));
      const day = Number(request.params.day);
      if (!loan) return reply.code(404).send({ error: "Loan not found" });
      if (!Number.isSafeInteger(day) || day <= 0 || day % 86_400 !== 0) {
        return reply.code(400).send({ error: "day must be a UTC midnight timestamp" });
      }
      if (!loan.vrm_site_id) return reply.code(409).send({ error: "Loan has no VRM site" });
      try {
        const [energy, devices] = await Promise.all([
          vrm.energy(loan.vrm_site_id, day, day + 86_399),
          vrm.devices(loan.vrm_site_id),
        ]);
        const readings = Array.from({ length: 24 }, () => 0);
        for (const { timestamp, wh } of energy) {
          const hour = Math.floor((timestamp - day) / 3600);
          if (hour >= 0 && hour < 24) readings[hour] = readings[hour]! + Number(wh);
        }
        return { siteId: loan.vrm_site_id, day, readings, devices };
      } catch (error) {
        request.log.warn({ error }, "VRM comparison unavailable");
        return reply
          .code(502)
          .send({ error: "This Victron system is not open to this app right now" });
      }
    },
  );
  app.get<{ Params: { address: string } }>("/lenders/:address/positions", async (request) => {
    const positions = await lenderPositions(db, request.params.address);
    return mapConcurrent(positions, 5, async (position) => ({
      ...position,
      claimable: String(
        await chain.query<bigint>("claimable", {
          lender: request.params.address,
          id: BigInt(position.id),
        }),
      ),
    }));
  });
  app.get<{ Params: { address: string } }>("/operators/:address/loans", async (request) =>
    operatorLoans(db, request.params.address),
  );

  app.post<{ Body: { wallet: string } }>(
    "/auth/challenge",
    authRateLimit,
    async (request, reply) => {
      const origin = request.headers.origin ?? options.allowedOrigin;
      if (options.allowedOrigin !== "*" && origin !== options.allowedOrigin) {
        return reply.code(403).send({ error: "Origin is not allowed" });
      }
      try {
        Keypair.fromPublicKey(request.body.wallet);
      } catch {
        return reply.code(400).send({ error: "A valid Stellar wallet is required" });
      }
      const id = randomUUID();
      const now = Math.floor(Date.now() / 1000);
      const expiresAt = now + 300;
      const message = [
        "Solar kiosk admin sign-in",
        `Origin: ${origin}`,
        `Wallet: ${request.body.wallet}`,
        `Nonce: ${id}`,
        `Issued at: ${new Date(now * 1000).toISOString()}`,
        `Expires at: ${new Date(expiresAt * 1000).toISOString()}`,
      ].join("\n");
      await db.query("DELETE FROM challenges WHERE expires_at < $1", [now - 3600]);
      await db.query(
        "INSERT INTO challenges (id, wallet, origin, message, expires_at) VALUES ($1,$2,$3,$4,$5)",
        [id, request.body.wallet, origin, message, expiresAt],
      );
      return { id, message, expires_at: expiresAt };
    },
  );

  app.post<{ Body: { id: string; wallet: string; signature: string } }>(
    "/auth/login",
    authRateLimit,
    async (request, reply) => {
      const result = await db.query("SELECT * FROM challenges WHERE id = $1 AND wallet = $2", [
        request.body.id,
        request.body.wallet,
      ]);
      const challenge = result.rows[0];
      if (
        !challenge ||
        challenge.consumed_at ||
        Number(challenge.expires_at) < Math.floor(Date.now() / 1000)
      ) {
        return reply.code(401).send({ error: "Challenge is invalid, used, or expired" });
      }
      const origin = request.headers.origin ?? options.allowedOrigin;
      if (challenge.origin !== origin)
        return reply.code(403).send({ error: "Origin does not match the challenge" });
      const signature = Uint8Array.from(Buffer.from(request.body.signature, "base64"));
      const valid = Keypair.fromPublicKey(request.body.wallet).verifyMessage(
        challenge.message,
        signature,
      );
      if (!valid) return reply.code(401).send({ error: "Invalid SEP-53 signature" });
      const consumed = await db.query(
        "UPDATE challenges SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL RETURNING id",
        [request.body.id, Math.floor(Date.now() / 1000)],
      );
      if (!consumed.rowCount) return reply.code(401).send({ error: "Challenge was already used" });
      const admins = await chain.query<unknown[]>("admins");
      if (!admins.map(String).includes(request.body.wallet)) {
        return reply.code(403).send({ error: "Wallet is not a contract admin" });
      }
      return { token: app.jwt.sign({ sub: request.body.wallet }, { expiresIn: "1h" }) };
    },
  );

  app.post<{ Params: { id: string }; Body: Partial<LoanMetadataInput> }>(
    "/admin/loans/:id/metadata",
    { preHandler: requireAdmin },
    async (request, reply) => {
      const id = assertValidLoanId(request.params.id);
      const loan = await chain.loan(id);
      if (loan.manager !== adminWallets.get(request)) {
        return reply.code(403).send({ error: "Wallet is not this loan's manager" });
      }
      const input = requiredMetadata(request.body);
      await vrm.overallStats(input.vrm_site_id);
      const existing = await getLoan(db, id);
      await db.transaction(async (client) => {
        if (!existing && typeof chain.syncLoan === "function") {
          try {
            await chain.syncLoan(client, id);
          } catch {
            // If the loan does not exist on-chain yet, fall through to 404 below.
          }
        }
        await saveMetadata(client, id, input);
      });
      const result = await getLoan(db, id);
      return result ?? reply.code(404).send({ error: "Loan not found" });
    },
  );

  app.get<{ Params: { siteId: string } }>(
    "/admin/vrm/:siteId",
    { preHandler: requireAdmin },
    async (request) => ({ accessible: true, stats: await vrm.overallStats(request.params.siteId) }),
  );

  app.get("/admin/reporter", { preHandler: requireAdmin }, async () => {
    const [balance, failures] = await Promise.all([
      chain.nativeBalance(config.reporterAddress).catch(() => "0"),
      reporterFailures(db),
    ]);
    return { address: config.reporterAddress, xlm_balance: balance, failures };
  });

  app.post<{ Params: { id: string; day: string } }>(
    "/admin/loans/:id/reports/:day",
    { preHandler: requireAdmin },
    async (request, reply) => {
      if (!queue) return reply.code(503).send({ error: "Reporter queue is not configured" });
      const id = assertValidLoanId(request.params.id);
      const day = Number(request.params.day);
      try {
        assertUtcMidnight(day);
      } catch (error) {
        return reply
          .code(400)
          .send({ error: error instanceof Error ? error.message : "Invalid UTC day timestamp" });
      }
      const loan = await chain.loan(id);
      if (loan.manager !== adminWallets.get(request)) {
        return reply.code(403).send({ error: "Wallet is not this loan's manager" });
      }
      if (loan.phase !== "Active") return reply.code(409).send({ error: "Loan is not active" });
      if (day < loan.first_day)
        return reply.code(400).send({ error: "Report day is before loan activation" });
      if (weekStart(day) < loan.next_week)
        return reply.code(409).send({ error: "Week has already been invoiced" });
      const metadata = await getLoan(db, id);
      if (!metadata?.vrm_site_id) return reply.code(409).send({ error: "Loan has no VRM site" });
      const report = await vrm.dailyReport(
        metadata.vrm_site_id,
        day,
        await chain.latestLedgerTime(),
      );
      if (report.kind !== "report") {
        return reply.code(409).send({ error: `VRM day is ${report.kind}; no report was queued` });
      }
      await queue.enqueue("report", loan.id, { day, readings: report.readings });
      return reply.code(202).send({ status: "queued" });
    },
  );

  app.setErrorHandler((error: unknown, _request, reply) => {
    app.log.error(error);
    const value = error as { message?: string; statusCode?: number };
    const statusCode = value.statusCode ?? 500;
    const message =
      statusCode >= 500 ? "Internal server error" : (value.message ?? "Request failed");
    void reply.code(statusCode).send({ error: message });
  });

  return app;
}
