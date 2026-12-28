import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  configFromEnv,
  type LoanMetadataInput,
  type LoanTerms,
  type NetworkName,
  type PublicConfig,
} from "@solar/shared";
import {
  Address,
  BASE_FEE,
  contract,
  Keypair,
  Operation,
  rpc,
  scValToNative,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

import { address, loanTermsScVal, saveLoan, StellarService, u64 } from "../apps/api/src/chain.js";
import type { Database } from "../apps/api/src/db.js";
import { saveMetadata } from "../apps/api/src/repository.js";

export interface Evidence {
  network: NetworkName;
  contractId: string;
  tokenSac: string;
  wasmHash?: string;
  sourceCommit?: string;
  transactions: Array<{ step: string; hash: string; explorer: string }>;
  loans?: Record<
    string,
    { vrmSiteId: string; createTx: string; dataSource?: "vrm" | "simulation" }
  >;
  verification?: {
    loanId: string;
    reportCount: number;
    weekCount: number;
    principal?: string;
    returnBps?: number;
    contributions: string[];
    claims: string[];
    totalPaid: string;
    totalClaimed: string;
    verifiedAt: string;
    dataSource?: "vrm" | "simulation";
  };
}

export function loadEnv(): void {
  const external = new Set(Object.keys(process.env));
  const loadFile = (file: string) => {
    if (!existsSync(file)) return;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match || line.trimStart().startsWith("#")) continue;
      const [, key, raw] = match;
      if (external.has(key!)) continue;
      process.env[key!] = raw?.replace(/^(['"])(.*)\1$/, "$2") ?? "";
    }
  };
  loadFile(".env");
  loadFile(process.env.STELLAR_NETWORK === "mainnet" ? ".env.mainnet.local" : ".env.testnet.local");
}

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function roleKey(role: string): Keypair {
  return Keypair.fromSecret(required(`${role}_SECRET_KEY`));
}

export function network(): NetworkName {
  const value = process.env.STELLAR_NETWORK ?? "testnet";
  if (value !== "testnet" && value !== "mainnet")
    throw new Error("STELLAR_NETWORK must be testnet or mainnet");
  return value;
}

export function guardMainnet(): void {
  if (network() === "mainnet" && process.env.ALLOW_MAINNET !== "true") {
    throw new Error("Set ALLOW_MAINNET=true to authorize a real-funds mainnet run");
  }
}

export function config(): PublicConfig {
  return configFromEnv(process.env);
}

export function deploymentPath(value: NetworkName, suffix = "json"): string {
  return path.join("deployments", `${value}.${suffix}`);
}

export function readEvidence(value: NetworkName): Evidence {
  const file = deploymentPath(value);
  if (!existsSync(file)) throw new Error(`${file} is missing; deploy first`);
  return JSON.parse(readFileSync(file, "utf8")) as Evidence;
}

export function saveEvidence(evidence: Evidence): void {
  mkdirSync("deployments", { recursive: true });
  writeFileSync(deploymentPath(evidence.network), `${JSON.stringify(evidence, null, 2)}\n`);
}

export function record(
  evidence: Evidence,
  step: string,
  hash: string,
  configValue: PublicConfig,
): void {
  if (
    !evidence.transactions.some(
      (transaction) => transaction.step === step && transaction.hash === hash,
    )
  ) {
    evidence.transactions.push({ step, hash, explorer: `${configValue.explorerUrl}/tx/${hash}` });
  }
  saveEvidence(evidence);
}

export async function sendPrepared(
  server: rpc.Server,
  transaction: Transaction,
  signer: Keypair,
): Promise<{ hash: string; response: rpc.Api.GetSuccessfulTransactionResponse }> {
  transaction.sign(signer);
  const sent = await server.sendTransaction(transaction);
  if (sent.status === "ERROR")
    throw new Error(sent.errorResult?.toXDR("base64") ?? "Transaction rejected");
  if (sent.status === "TRY_AGAIN_LATER")
    throw new Error("Network busy; retry the same transaction");
  const final = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(`Transaction ${sent.hash} did not succeed`);
  return { hash: sent.hash, response: final };
}

export async function invoke(
  chain: StellarService,
  signer: Keypair,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<{ hash: string; result: unknown }> {
  const signed = await chain.signedInvocation(signer, method, args);
  const sent = await chain.rpc.sendTransaction(signed.transaction);
  if (sent.status === "ERROR")
    throw new Error(sent.errorResult?.toXDR("base64") ?? "Transaction rejected");
  if (sent.status === "TRY_AGAIN_LATER")
    throw new Error("Network busy; retry the same transaction");
  const final = await chain.rpc.pollTransaction(sent.hash, { attempts: 40 });
  if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(`Transaction ${sent.hash} did not succeed`);
  return { hash: sent.hash, result: final.returnValue ? scValToNative(final.returnValue) : null };
}

export async function uploadWasm(
  server: rpc.Server,
  owner: Keypair,
  passphrase: string,
  wasm: Uint8Array,
): Promise<{ hash: string; wasmHash: string }> {
  const account = await server.getAccount(owner.publicKey());
  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: passphrase,
  })
    .addOperation(Operation.uploadContractWasm({ wasm }))
    .setTimeout(300)
    .build();
  const prepared = await server.prepareTransaction(transaction);
  const { hash } = await sendPrepared(server, prepared, owner);
  return { hash, wasmHash: createHash("sha256").update(wasm).digest("hex") };
}

export async function deployContract(
  chain: StellarService,
  owner: Keypair,
  wasmHash: string,
  constructorArgs: Record<string, xdr.ScVal> | null = null,
): Promise<{ contractId: string; hash: string }> {
  const assembled = await contract.Client.deploy(constructorArgs, {
    wasmHash,
    address: owner.publicKey(),
    publicKey: owner.publicKey(),
    signTransaction: owner,
    signAuthEntry: owner,
    networkPassphrase: chain.config.networkPassphrase,
    rpcUrl: chain.config.rpcUrl,
    restore: true,
  });
  const sent = await assembled.signAndSend();
  const deployed = sent.result as { options: { contractId: string } };
  const hash = sent.sendTransactionResponse?.hash;
  if (!hash) throw new Error("Deployment returned no transaction hash");
  return { contractId: deployed.options.contractId, hash };
}

// Synthetic installations registered in VRM. See simulation/README.md.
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

// Real systems Victron shares publicly for demonstrations, with the names VRM shows for them.
const victronDemoSystems: Record<string, string> = {
  "209689": "Off-grid",
  "219742": "ESS System",
  "374891": "Multiple EV Chargers",
};

export function metadataFor(siteId: string, dataSource: "vrm" | "simulation"): LoanMetadataInput {
  const shared = { photo_url: "", vrm_site_id: siteId, data_source: dataSource };
  if (dataSource === "simulation") {
    const profile = simulationProfiles[siteId];
    if (!profile) throw new Error(`No simulation metadata profile for VRM site ${siteId}`);
    return {
      ...shared,
      ...profile,
      operator_name: "Testnet demo operator",
      description: "Synthetic VRM installation used for demonstration; telemetry is simulated.",
      kit_description:
        "Solar panels, battery bank, charging points, and Victron charge controller.",
    };
  }
  const system = victronDemoSystems[siteId];
  return {
    ...shared,
    display_name: system ? `Victron demo: ${system}` : `Solar kiosk on VRM site ${siteId}`,
    operator_name: "Testnet demo operator",
    town: "",
    country: "",
    description: system
      ? "Test loan repaid from a real system that Victron shares publicly for demonstrations. It is not one of our kiosks."
      : "A solar battery-charging kiosk repaid from Victron energy production.",
    kit_description: system
      ? "See the equipment list Victron reports for this site."
      : "Solar panels, battery bank, charging points, and Victron charge controller.",
  };
}

export async function createSeededLoan(
  chain: StellarService,
  db: Database,
  admin: Keypair,
  terms: LoanTerms,
  metadata: LoanMetadataInput,
): Promise<{ id: string; hash: string }> {
  const created = await invoke(chain, admin, "create_loan", [
    address(admin.publicKey()),
    loanTermsScVal(terms),
  ]);
  const id = BigInt(created.result as string | number | bigint).toString();
  const loan = await chain.loan(id);
  await db.transaction(async (client) => {
    await saveLoan(client, loan);
    await saveMetadata(client, id, metadata);
  });
  return { id, hash: created.hash };
}

export function adminsScVal(addresses: string[]): xdr.ScVal {
  return xdr.ScVal.scvVec(addresses.map((value) => new Address(value).toScVal()));
}

export function loanIdArgument(id: string): xdr.ScVal {
  return u64(id);
}
