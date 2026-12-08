import pg from "pg";
import "../scripts/network";
import { findingEncrypted, opened } from "./people";

export function testPool() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL must point at a disposable database for browser tests.");
  return new pg.Pool({ connectionString: url, max: 2 });
}

export async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  const pool = testPool();
  try {
    // Names, addresses and results are stored encrypted (decision 0059): rows come back opened, as the site reads them.
    const result = await pool.query(await findingEncrypted(query, params), params);
    // Several statements give a list of results, as before.
    if (Array.isArray(result)) return (result as unknown as { rows: T[] }).rows as T[];
    return (await opened(result.rows)) as T[];
  } finally {
    await pool.end();
  }
}
