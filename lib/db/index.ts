import { withQueueWakeups } from "@/lib/queue/outbox";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "@/db/schema";
import { parsePostgresNumber } from "./postgres-result";

const url = process.env.DATABASE_URL ||
  (process.env.ZYX_POSTGRES_BUILD_PLACEHOLDER === "1"
    ? "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder"
    : undefined);

if (!url) throw new Error("DATABASE_URL is required");

try {
  const parsed = new URL(url);
  if ((parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") || !parsed.hostname) throw new Error();
} catch {
  throw new Error("DATABASE_URL must be a PostgreSQL connection URL");
}

const { Pool, types } = pg;
types.setTypeParser(20, "text", parsePostgresNumber);
types.setTypeParser(1700, "text", parsePostgresNumber);

const parsedPoolMax = Number.parseInt(process.env.PG_POOL_MAX ?? "", 10);
const defaultPoolMax = process.env.ZYX_COMPUTE_RUNTIME === "neon" ? 5 : 10;
export const pool = new Pool({
  connectionString: url,
  max: Number.isFinite(parsedPoolMax) && parsedPoolMax > 0 ? parsedPoolMax : defaultPoolMax,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  allowExitOnIdle: true,
});
export type AppDatabase = NodePgDatabase<Record<string, never>>;

// Keep runtime relational metadata attached for `relational(db)` callers while
// exposing a lightweight type so `tsc` does not instantiate 244 relational table
// graphs in every file that only uses core query builders.
export const db: AppDatabase = drizzle(pool, { schema }) as unknown as AppDatabase;
const transaction = db.transaction.bind(db);
db.transaction = (run, config) => withQueueWakeups(() => transaction(run, config));
