import { resolveNetworkConfig } from "@solar/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { StellarService } from "./chain.js";
import { Database } from "./db.js";
import { VrmClient } from "./vrm.js";

const enabled = Boolean(process.env.TEST_DATABASE_URL);
const db = new Database(
  process.env.TEST_DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar",
);
const wallet = Keypair.random();
const config = resolveNetworkConfig("testnet", {
  contractId: "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF",
  reporterAddress: wallet.publicKey(),
});

describe.skipIf(!enabled)("API authentication", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    process.env.LOG_LEVEL = "silent";
    await db.migrate();
    await db.query("TRUNCATE challenges CASCADE");
    const chain = {
      config,
      query: async (method: string) => (method === "admins" ? [wallet.publicKey()] : []),
      rpc: { getHealth: async () => ({ status: "healthy" }) },
      nativeBalance: async () => "100000000",
    } as unknown as StellarService;
    const vrm = { healthy: async () => true } as unknown as VrmClient;
    app = await buildApp({
      config,
      db,
      chain,
      vrm,
      allowedOrigin: "http://localhost:5173",
      jwtSecret: "integration-test-secret-that-is-long-enough",
    });
  });

  afterAll(async () => {
    await app?.close();
    await db.close();
  });

  it("verifies SEP-53 signatures and consumes challenges once", async () => {
    const challenge = await app.inject({
      method: "POST",
      url: "/auth/challenge",
      headers: { origin: "http://localhost:5173" },
      payload: { wallet: wallet.publicKey() },
    });
    expect(challenge.statusCode).toBe(200);
    const { id, message } = challenge.json();
    const signatureBytes = wallet.signMessage(message);
    const signature = Buffer.from(signatureBytes).toString("base64");
    expect(
      Keypair.fromPublicKey(wallet.publicKey()).verifyMessage(
        message,
        Uint8Array.from(Buffer.from(signature, "base64")),
      ),
    ).toBe(true);
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { id, wallet: wallet.publicKey(), signature },
    });
    expect(login.statusCode, JSON.stringify(login.json())).toBe(200);
    const token = login.json().token;
    const reporter = await app.inject({
      method: "GET",
      url: "/admin/reporter",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(reporter.statusCode).toBe(200);
    expect(reporter.json().xlm_balance).toBe("100000000");
    const replay = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { id, wallet: wallet.publicKey(), signature },
    });
    expect(replay.statusCode).toBe(401);
  });

  it("serves Swagger and public configuration", async () => {
    expect((await app.inject("/openapi.json")).statusCode).toBe(200);
    const response = await app.inject("/config");
    expect(response.statusCode).toBe(200);
    expect(response.json().token.code).toBe("USDC");
  });
});
