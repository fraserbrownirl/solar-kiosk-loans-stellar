import { loadEnv, network } from "../scripts/lib.js";
import { VrmClient } from "../apps/api/src/vrm.js";

loadEnv();
if (network() !== "testnet") throw new Error("Synthetic VRM verification is testnet-only");
if (process.env.VRM_DATA_SOURCE !== "simulation") throw new Error("Set VRM_DATA_SOURCE=simulation");
if (!process.env.VRM_ACCESS_TOKEN) throw new Error("VRM_ACCESS_TOKEN is required");
const sites = (process.env.VRM_DEMO_SITES ?? "")
  .split(",")
  .map((site) => site.trim())
  .filter(Boolean);
if (sites.length !== 3) throw new Error("VRM_DEMO_SITES must contain exactly three site IDs");

const client = new VrmClient({ mode: "production", accessToken: process.env.VRM_ACCESS_TOKEN });
const now = Math.floor(Date.now() / 1000);
for (const siteId of sites) {
  if (!/^\d+$/.test(siteId)) throw new Error(`Invalid VRM site ID: ${siteId}`);
  await client.overallStats(siteId);
  const stats = await client.hourlyStats(siteId, now - 7 * 86_400, now);
  const points = stats?.records?.kwh ?? [];
  if (points.length === 0) throw new Error(`No solar readings returned for site ${siteId}`);
  for (const [timestamp, kwh] of points) {
    if (!Number.isFinite(timestamp) || !Number.isFinite(kwh) || kwh < 0) {
      throw new Error(`Invalid solar reading for site ${siteId}`);
    }
  }
  const latest = Math.max(...points.map(([timestamp]) => Math.floor(timestamp / 1000)));
  console.log(
    `[simulation] ${siteId}: ${points.length} solar readings; latest ${new Date(latest * 1000).toISOString()}`,
  );
}
console.log(
  JSON.stringify({ result: "success", siteCount: sites.length, dataSource: "simulation" }),
);
