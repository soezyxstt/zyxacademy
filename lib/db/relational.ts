import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@/db/schema";

export type RelationalDatabase = NodePgDatabase<typeof schema>;
export type RelationalTransaction = Parameters<Parameters<RelationalDatabase["transaction"]>[0]>[0];

/**
 * Narrows the shared Drizzle db handle to the full relational schema type for
 * modules using `db.query.*`, avoiding expanding all 244 relational table types
 * across the rest of the codebase.
 */
export function relational(database: unknown): RelationalDatabase {
  return database as RelationalDatabase;
}

export function relationalTx(tx: unknown): RelationalTransaction {
  return tx as RelationalTransaction;
}
