import pg from "pg";
import "../scripts/network";

/** The sample site's own database: never the development or test database. */
export function demoUrl() {
  const url = process.env.DEMO_DATABASE_URL ?? "";
  if (!url || url === process.env.DATABASE_URL || url === process.env.TEST_DATABASE_URL)
    throw new Error("DEMO_DATABASE_URL must point at its own disposable database.");
  return url;
}

let pool: pg.Pool | null = null;

/** One connection, kept open between queries so loading a remote database stays quick. */
export async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  pool ??= new pg.Pool({
    connectionString: demoUrl(),
    max: 1,
    idleTimeoutMillis: 1000,
    allowExitOnIdle: true,
  });
  return (await pool.query(query, params)).rows as T[];
}
