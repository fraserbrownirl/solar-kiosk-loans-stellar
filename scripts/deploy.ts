import { readFileSync } from "node:fs";

import { Address } from "@stellar/stellar-sdk";

import { StellarService } from "../apps/api/src/chain.js";
import {
  adminsScVal,
  config,
  deployContract,
  guardMainnet,
  invoke,
  loadEnv,
  network,
  record,
  roleKey,
  saveEvidence,
  uploadWasm,
  type Evidence,
} from "./lib.js";

loadEnv();
guardMainnet();
const selectedNetwork = network();
const owner = roleKey("OWNER");
const admin = roleKey("ADMIN");
const reporter = roleKey("REPORTER");
const wasmPath = process.env.WASM_PATH ?? "target/wasm32v1-none/release/solar_kiosk_loans.wasm";
const wasm = readFileSync(wasmPath);
const initialConfig = config();
if (!initialConfig.contractId) initialConfig.contractId = initialConfig.token.sac;
const initialChain = new StellarService(initialConfig);
const uploaded = await uploadWasm(initialChain.rpc, owner, initialConfig.networkPassphrase, wasm);
const deployed = await deployContract(initialChain, owner, uploaded.wasmHash);
const configured = config();
configured.contractId = deployed.contractId;
configured.reporterAddress = reporter.publicKey();
const chain = new StellarService(configured);
const initialized = await invoke(chain, owner, "init", [
  new Address(owner.publicKey()).toScVal(),
  new Address(configured.token.sac).toScVal(),
  adminsScVal([admin.publicKey()]),
]);
await chain.verifyStartup();
const evidence: Evidence = {
  network: selectedNetwork,
  contractId: deployed.contractId,
  tokenSac: configured.token.sac,
  transactions: [],
};
saveEvidence(evidence);
record(evidence, "Upload contract WASM", uploaded.hash, configured);
record(evidence, "Deploy contract", deployed.hash, configured);
record(evidence, "Initialize owner, token, and admins", initialized.hash, configured);
console.log(JSON.stringify({ network: selectedNetwork, contractId: deployed.contractId, token: configured.token, wasmHash: uploaded.wasmHash }, null, 2));
