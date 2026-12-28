import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  address,
  configFromEnv,
  type EnergyDataSource,
  type LoanMetadataInput,
  loanTermsScVal,
  type LoanTerms,
  type NetworkName,
  type PublicConfig,
} from "@solar/shared";
import {
  BASE_FEE,
  contract,
  Keypair,
  Operation,
  rpc,
  scValToNative,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

import type { StellarService } from "../apps/api/src/chain.js";
import type { Database } from "../apps/api/src/db.js";
import { saveLoan } from "../apps/api/src/read-model.js";
import { saveMetadata } from "../apps/api/src/repository.js";

export interface Evidence {
  network: NetworkName;
  contractId: string;
  tokenSac: string;
  wasmHash?: string;
  sourceCommit?: string;
  transactions: Array<{ step: string; hash: string; explorer: string }>;
  /** `metadata` is what the API shows for these loans when it starts with an empty database. */
  loans?: Record<
    string,
    {
      vrmSiteId: string;
      createTx: string;
      dataSource?: EnergyDataSource;
      metadata?: LoanMetadataInput;
    }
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
    dataSource?: EnergyDataSource;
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

/** Creates a loan, stores it locally, and records the transaction and metadata as evidence. */
export async function createSeededLoan(
  context: { chain: StellarService; db: Database; admin: Keypair; evidence: Evidence },
  step: (id: string) => string,
  terms: LoanTerms,
  metadata: LoanMetadataInput,
): Promise<{ id: string; hash: string }> {
  const { chain, db, admin, evidence } = context;
  const created = await invoke(chain, admin, "create_loan", [
    address(admin.publicKey()),
    loanTermsScVal(terms),
  ]);
  const id = String(created.result);
  const loan = await chain.loan(id);
  await db.transaction(async (client) => {
    await saveLoan(client, loan);
    await saveMetadata(client, id, metadata);
  });
  evidence.loans ??= {};
  evidence.loans[id] = {
    vrmSiteId: metadata.vrm_site_id,
    createTx: created.hash,
    dataSource: metadata.data_source ?? "vrm",
    metadata,
  };
  record(evidence, step(id), created.hash, chain.config);
  return { id, hash: created.hash };
}

export function adminsScVal(addresses: string[]): xdr.ScVal {
  return xdr.ScVal.scvVec(addresses.map(address));
}
