import { Database } from "../apps/api/src/db.js";
import { saveMetadata } from "../apps/api/src/repository.js";
import { loadEnv, metadataFor, network, readEvidence } from "./lib.js";

loadEnv();
const evidence = readEvidence(network());
const db = new Database(process.env.DATABASE_URL ?? "postgres://solar:solar@localhost:5432/solar");
await db.migrate();
for (const [id, loan] of Object.entries(evidence.loans ?? {})) {
  const displayName = id === "5" ? "Stellar end-to-end solar kiosk" : `Solar kiosk demo ${id}`;
  await db.transaction((client) =>
    saveMetadata(client, id, metadataFor(loan.vrmSiteId, displayName)),
  );
  console.log(`Synced metadata for loan #${id} on VRM site ${loan.vrmSiteId}`);
}
await db.close();
