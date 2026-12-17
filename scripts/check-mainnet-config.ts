import { loadEnv } from "./lib.js";

process.env.STELLAR_NETWORK = "mainnet";
loadEnv();
const names = [
  "OWNER_SECRET_KEY",
  "ADMIN_SECRET_KEY",
  "REPORTER_SECRET_KEY",
  "LENDER_1_SECRET_KEY",
  "LENDER_2_SECRET_KEY",
  "LENDER_3_SECRET_KEY",
  "OPERATOR_SECRET_KEY",
  "SUPPLIER_SECRET_KEY",
  "VRM_ACCESS_TOKEN",
];
for (const name of names) {
  console.log(`${name}: ${process.env[name] ? "configured" : "missing"}`);
}
