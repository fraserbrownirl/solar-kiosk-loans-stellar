import { randomUUID } from "node:crypto";

import { Keypair } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";

import type { AppOptions } from "../app.js";
import { HttpError } from "../errors.js";
import { routes } from "../schemas.js";

const CHALLENGE_LIFETIME_SECONDS = 300;
const EXPIRED_CHALLENGE_RETENTION_SECONDS = 3600;

interface Challenge {
  origin: string;
  message: string;
  expires_at: string;
  consumed_at: string | null;
}

/** SEP-53 sign-in: the wallet signs a single-use message, and the contract decides who is admin. */
export function registerAuthRoutes(app: FastifyInstance, options: AppOptions): void {
  const { db, chain, allowedOrigin } = options;
  const config = { rateLimit: { max: 20, timeWindow: "1 minute" } };
  const now = () => Math.floor(Date.now() / 1000);

  app.post<{ Body: { wallet: string } }>(
    "/auth/challenge",
    { schema: routes.challenge, config },
    async (request) => {
      const { wallet } = request.body;
      const origin = request.headers.origin ?? allowedOrigin;
      if (allowedOrigin !== "*" && origin !== allowedOrigin) {
        throw new HttpError(403, "Origin is not allowed");
      }
      try {
        Keypair.fromPublicKey(wallet);
      } catch {
        throw new HttpError(400, "A valid Stellar wallet is required");
      }
      const id = randomUUID();
      const issuedAt = now();
      const expiresAt = issuedAt + CHALLENGE_LIFETIME_SECONDS;
      const message = [
        "Solar kiosk admin sign-in",
        `Origin: ${origin}`,
        `Wallet: ${wallet}`,
        `Nonce: ${id}`,
        `Issued at: ${new Date(issuedAt * 1000).toISOString()}`,
        `Expires at: ${new Date(expiresAt * 1000).toISOString()}`,
      ].join("\n");
      await db.query("DELETE FROM challenges WHERE expires_at < $1", [
        issuedAt - EXPIRED_CHALLENGE_RETENTION_SECONDS,
      ]);
      await db.query(
        "INSERT INTO challenges (id, wallet, origin, message, expires_at) VALUES ($1,$2,$3,$4,$5)",
        [id, wallet, origin, message, expiresAt],
      );
      return { id, message, expires_at: expiresAt };
    },
  );

  app.post<{ Body: { id: string; wallet: string; signature: string } }>(
    "/auth/login",
    { schema: routes.login, config },
    async (request) => {
      const { id, wallet, signature } = request.body;
      const { rows } = await db.query<Challenge & Record<string, unknown>>(
        "SELECT * FROM challenges WHERE id = $1 AND wallet = $2",
        [id, wallet],
      );
      const challenge = rows[0];
      if (!challenge || challenge.consumed_at || Number(challenge.expires_at) < now()) {
        throw new HttpError(401, "Challenge is invalid, used, or expired");
      }
      if (challenge.origin !== (request.headers.origin ?? allowedOrigin)) {
        throw new HttpError(403, "Origin does not match the challenge");
      }
      if (!verifySignature(wallet, challenge.message, signature)) {
        throw new HttpError(401, "Invalid SEP-53 signature");
      }
      // The conditional update, not the check above, is what makes a challenge single-use.
      const consumed = await db.query(
        "UPDATE challenges SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL",
        [id, now()],
      );
      if (!consumed.rowCount) throw new HttpError(401, "Challenge was already used");
      if (!(await chain.admins()).includes(wallet)) {
        throw new HttpError(403, "Wallet is not a contract admin");
      }
      return { token: app.jwt.sign({ sub: wallet }, { expiresIn: "1h" }) };
    },
  );
}

function verifySignature(wallet: string, message: string, signature: string): boolean {
  try {
    const bytes = Uint8Array.from(Buffer.from(signature, "base64"));
    return Keypair.fromPublicKey(wallet).verifyMessage(message, bytes);
  } catch {
    return false;
  }
}
