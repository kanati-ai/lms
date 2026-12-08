// Applies database migrations from ./drizzle. Uses DATABASE_URL (unpooled where the host offers it).
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import "./network.ts";
import pg from "pg";

/**
 * The unpooled address is used only when it is the same database as DATABASE_URL (the host's pooler and direct
 * addresses differ only by "-pooler"). Otherwise DATABASE_URL wins: an address given on the command line for a
 * test database must never be swapped for the development database's unpooled address from .env.local
 * (12 November 2026).
 */
function chosen(): string | undefined {
  const main = process.env.DATABASE_URL;
  // The account that owns the tables (MIGRATION_DATABASE_URL), where the site itself uses a limited one
  // (docs/install.md, The site's database account), then the unpooled address. Each only for the same database.
  const others = [process.env.MIGRATION_DATABASE_URL, process.env.DATABASE_URL_UNPOOLED].filter(
    (u): u is string => Boolean(u),
  );
  if (!main) return others[0];
  const key = (u: string) => {
    const x = new URL(u);
    return `${x.hostname.replace("-pooler", "")}/${x.pathname}`;
  };
  for (const other of others) {
    try {
      if (key(main) === key(other)) return other;
    } catch {
      // Not an address: ignored.
    }
  }
  return main;
}
const url = chosen();
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const pool = new pg.Pool({ connectionString: url, max: 1 });
await migrate(drizzle({ client: pool }), { migrationsFolder: "./drizzle" });
await pool.end();
console.log("Migrations applied.");
