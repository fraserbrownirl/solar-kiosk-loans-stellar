import { existsSync, readFileSync } from "node:fs";

import type { LoanMetadataInput, NetworkName } from "@solar/shared";

import type { Database } from "./db.js";
import { saveMetadata } from "./repository.js";

interface PublishedDeployment {
  contractId: string;
  loans?: Record<string, { metadata?: LoanMetadataInput }>;
}

/**
 * Fills in metadata published with the deployment for loans that have none.
 *
 * Names, locations, and the simulated-data label are not on-chain, so a new database would
 * otherwise show the demo loans unnamed and present simulated energy as real.
 */
export async function applyPublishedMetadata(
  db: Database,
  network: NetworkName,
  contractId: string,
  directory = new URL("../../../deployments/", import.meta.url),
): Promise<number> {
  const file = new URL(`${network}.json`, directory);
  if (!existsSync(file)) return 0;
  const deployment = JSON.parse(readFileSync(file, "utf8")) as PublishedDeployment;
  if (deployment.contractId !== contractId) return 0;
  const { rows } = await db.query<{ id: string }>("SELECT id FROM loans WHERE vrm_site_id = ''");
  let applied = 0;
  for (const { id } of rows) {
    const metadata = deployment.loans?.[id]?.metadata;
    if (!metadata) continue;
    await db.transaction((client) => saveMetadata(client, id, metadata));
    applied += 1;
  }
  return applied;
}
