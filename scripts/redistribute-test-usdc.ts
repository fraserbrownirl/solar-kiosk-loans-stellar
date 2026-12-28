import { Asset, BASE_FEE, Operation, TransactionBuilder, rpc } from "@stellar/stellar-sdk";

import { config, loadEnv, network, roleKey, sendPrepared } from "./lib.js";

loadEnv();
if (network() !== "testnet") throw new Error("Test USDC redistribution is testnet-only");
const selected = config();
const server = new rpc.Server(selected.rpcUrl, { timeout: 45_000 });
const lender3 = roleKey("LENDER_3").publicKey();
const operator = roleKey("OPERATOR").publicKey();
const asset = new Asset(selected.token.code, selected.token.issuer);
const transfers: Array<[string, Array<[string, string]>]> = [
  [
    "LENDER_1",
    [
      [lender3, "10"],
      [operator, "9"],
    ],
  ],
  ["LENDER_2", [[operator, "10"]]],
];
for (const [role, payments] of transfers) {
  const key = roleKey(role);
  const account = await server.getAccount(key.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: selected.networkPassphrase,
  });
  for (const [destination, amount] of payments) {
    builder.addOperation(Operation.payment({ destination, asset, amount }));
  }
  const result = await sendPrepared(server, builder.setTimeout(300).build(), key);
  console.log(`${role} redistribution ${result.hash}`);
}
