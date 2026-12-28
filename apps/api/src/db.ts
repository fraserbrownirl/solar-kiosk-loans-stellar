import { readdirSync, readFileSync } from "node:fs";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

export function jsonSafe(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonSafe(item)]));
  }
  return value;
}

export class Database {
  readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 10 });
    // Without a listener, a dropped idle connection would crash the process. The pool reconnects.
    this.pool.on("error", (error) => console.error("Idle PostgreSQL connection lost", error));
  }

  async migrate(): Promise<void> {
    await this.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const directory = new URL("../migrations/", import.meta.url);
    const files = readdirSync(directory)
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const file of files) {
      await this.transaction(async (client) => {
        const applied = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [
          file,
        ]);
        if (applied.rowCount) return;
        await client.query(readFileSync(new URL(file, directory), "utf8"));
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      });
    }
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, values);
  }

  async healthy(): Promise<boolean> {
    try {
      await this.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
