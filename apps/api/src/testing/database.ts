import { randomBytes } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe } from "vitest";

import { Database } from "../db.js";

const serverUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI && !serverUrl) throw new Error("CI must set TEST_DATABASE_URL");

async function onServer(statement: string): Promise<void> {
  const client = new Client({ connectionString: serverUrl });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/**
 * A describe block with its own migrated database, emptied before each test. The database is
 * created and dropped here, so nothing already on the server is touched and test files can run in
 * parallel. Skipped when TEST_DATABASE_URL is not set.
 */
export function describeWithDatabase(name: string, suite: (db: () => Database) => void): void {
  describe.skipIf(!serverUrl)(name, () => {
    const databaseName = `solar_test_${randomBytes(6).toString("hex")}`;
    let db: Database;

    beforeAll(async () => {
      await onServer(`CREATE DATABASE ${databaseName}`);
      const url = new URL(serverUrl!);
      url.pathname = `/${databaseName}`;
      db = new Database(url.toString());
      await db.migrate();
    });

    beforeEach(async () => {
      await db.query(
        `TRUNCATE raw_events, loans, positions, reports, weeks, payments, claims, refunds,
           challenges, reporter_attempts, reporter_queue, settings`,
      );
      await db.query(
        "UPDATE indexer_state SET cursor = NULL, contract_id = NULL, snapshot_ledger = NULL",
      );
    });

    afterAll(async () => {
      await db?.close();
      await onServer(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    });

    suite(() => db);
  });
}
