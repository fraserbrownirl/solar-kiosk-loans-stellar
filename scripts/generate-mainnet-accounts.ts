import { existsSync, writeFileSync } from "node:fs";

import { Keypair } from "@stellar/stellar-sdk";

const file = ".env.mainnet.local";
if (existsSync(file)) throw new Error(`${file} already exists; refusing to replace it`);
const roles = [
  "OWNER",
  "ADMIN",
  "REPORTER",
  "LENDER_1",
  "LENDER_2",
  "LENDER_3",
  "OPERATOR",
  "SUPPLIER",
];
const accounts = roles.map((role) => ({ role, keypair: Keypair.random() }));
const lines = [
  "STELLAR_NETWORK=mainnet",
  "STELLAR_NETWORK_PASSPHRASE=Public Global Stellar Network ; September 2015",
  "STELLAR_RPC_URL=https://mainnet.sorobanrpc.com",
  "HORIZON_URL=https://horizon.stellar.org",
  "TOKEN_CODE=USDT0",
  "TOKEN_ISSUER=GATISXX6BZ6NC7IKQBY37CJD4SOZL3CYZJWXEDG6JVIY4WBS6KXJHN6Q",
  "TOKEN_SAC=CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF",
  "VRM_MODE=production",
  ...accounts.map(({ role, keypair }) => `${role}_SECRET_KEY=${keypair.secret()}`),
  "",
];
writeFileSync(file, lines.join("\n"), { mode: 0o600 });
for (const { role, keypair } of accounts) console.log(`${role} ${keypair.publicKey()}`);
console.log(`Wrote ${file} with mode 0600. Fund these accounts with real XLM and USDT0 only.`);
