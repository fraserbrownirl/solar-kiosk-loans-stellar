import { Asset, BASE_FEE, Operation, rpc, TransactionBuilder } from "@stellar/stellar-sdk";

import { config, loadEnv, network, roleKey, sendPrepared } from "./lib.js";

loadEnv();
if (network() !== "testnet") throw new Error("Account setup is only for testnet");
const selected = config();
const server = new rpc.Server(selected.rpcUrl, { timeout: 45_000 });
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
for (const role of roles) {
  const key = roleKey(role);
  await server.fundAddress(key.publicKey(), "https://friendbot.stellar.org");
  const account = await server.getAccount(key.publicKey());
  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: selected.networkPassphrase,
  })
    .addOperation(
      Operation.changeTrust({ asset: new Asset(selected.token.code, selected.token.issuer) }),
    )
    .setTimeout(300)
    .build();
  await sendPrepared(server, transaction, key);
  console.log(
    `${role} ${key.publicKey()} funded with XLM and ${selected.token.code} trustline enabled`,
  );
}
console.log(
  "Request Circle test USDC at https://faucet.circle.com (Stellar Testnet) for LENDER_1, LENDER_2, LENDER_3, and OPERATOR. The e2e preflight verifies the real asset balance.",
);
