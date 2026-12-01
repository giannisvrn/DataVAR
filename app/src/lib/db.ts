import "server-only";

import path from "node:path";
import { type DuckDBConnection, DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";

// The warehouse built by `uv run fdp dbt build`, opened read-only. Moving to
// Supabase Postgres later only changes this module.
const DATA_DIR = process.env.FDP_DATA_DIR ?? path.resolve(process.cwd(), "..", "data");
const WAREHOUSE = path.join(DATA_DIR, "warehouse.duckdb");

const globalForDb = globalThis as unknown as { fdpConnection?: Promise<DuckDBConnection> };

function connection(): Promise<DuckDBConnection> {
  globalForDb.fdpConnection ??= DuckDBInstance.create(WAREHOUSE, { access_mode: "READ_ONLY" })
    .then((db) => db.connect())
    .catch((err: unknown) => {
      // Let the next request try again, e.g. once the warehouse has been built.
      globalForDb.fdpConnection = undefined;
      throw err;
    });
  return globalForDb.fdpConnection;
}

/** Run a query with named parameters ($name) and return plain JSON rows. */
export async function query<T>(sql: string, params: Record<string, DuckDBValue> = {}): Promise<T[]> {
  const conn = await connection();
  const reader = await conn.runAndReadAll(sql, params);
  return reader.getRowObjectsJson() as T[];
}
