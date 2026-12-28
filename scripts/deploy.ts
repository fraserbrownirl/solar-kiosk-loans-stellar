import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { Address } from "@stellar/stellar-sdk";

import { StellarService } from "../apps/api/src/chain.js";
import {
  adminsScVal,
  config,
  deployContract,
  guardMainnet,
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
const deployed = await deployContract(initialChain, owner, uploaded.wasmHash, {
  owner: new Address(owner.publicKey()).toScVal(),
  token: new Address(initialConfig.token.sac).toScVal(),
  admins: adminsScVal([admin.publicKey()]),
});
const configured = config();
configured.contractId = deployed.contractId;
configured.reporterAddress = reporter.publicKey();
const chain = new StellarService(configured);
await chain.verifyStartup();
const [deployedOwner, deployedAdmins] = await Promise.all([
  chain.query<string>("owner"),
  chain.query<string[]>("admins"),
]);
if (deployedOwner !== owner.publicKey() || !deployedAdmins.includes(admin.publicKey())) {
  throw new Error("Deployed owner or admins do not match the deployment configuration");
}
const evidence: Evidence = {
  network: selectedNetwork,
  contractId: deployed.contractId,
  tokenSac: configured.token.sac,
  wasmHash: uploaded.wasmHash,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  transactions: [],
};
saveEvidence(evidence);
record(evidence, "Upload contract WASM", uploaded.hash, configured);
record(evidence, "Deploy and initialize contract", deployed.hash, configured);
console.log(
  JSON.stringify(
    {
      network: selectedNetwork,
      contractId: deployed.contractId,
      token: configured.token,
      wasmHash: uploaded.wasmHash,
    },
    null,
    2,
  ),
);
