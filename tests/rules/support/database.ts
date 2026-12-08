import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { createDatabase } from "~/server/db";

/**
 * A database of its own for each Unit Test file that needs one (the development playbook; docs/testing/rules.json, the rules
 * marked `database`). No two files share a database, so no test can be decided by what another file left behind or
 * by the order files run in.
 *
 * Each database is copied from a template that holds every migration and nothing else, made once and made again
 * only when the migrations change. The server is the one TEST_DATABASE_URL names; the template and the copies sit
 * beside its database, named `lms_rules_…`, and each copy is dropped when its file ends.
 */

const TEMPLATE = "lms_rules_template";

/** The test server's address, with the database part swapped for `name`. */
function on(name: string): string {
  const url = new URL(process.env.TEST_DATABASE_URL as string);
  url.pathname = `/${name}`;
  return url.toString();
}

/** What the template is made from: every migration, in order. A change to any of them makes a new template. */
function migrationsDigest(): string {
  const hash = createHash("sha256");
  for (const file of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    hash.update(file).update(readFileSync(`drizzle/${file}`));
  return hash.digest("hex").slice(0, 16);
}

async function asAdmin<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: on("postgres") });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** Makes the template if it is missing or was made from other migrations. Several files may ask at once. */
async function template(): Promise<void> {
  const digest = migrationsDigest();
  await asAdmin(async (admin) => {
    // One file at a time decides whether the template is current; the others wait.
    await admin.query("select pg_advisory_lock(424242)");
    try {
      const found = await admin.query<{ c: string | null }>(
        "select shobj_description(oid, 'pg_database') as c from pg_database where datname = $1",
        [TEMPLATE],
      );
      if (found.rows[0]?.c === digest) return;
      if (found.rows.length) await admin.query(`drop database ${TEMPLATE} with (force)`);
      await admin.query(`create database ${TEMPLATE}`);
      const pool = new pg.Pool({ connectionString: on(TEMPLATE), max: 1 });
      try {
        await migrate(drizzle({ client: pool }), { migrationsFolder: "./drizzle" });
      } finally {
        await pool.end();
      }
      await admin.query(`comment on database ${TEMPLATE} is '${digest}'`);
    } finally {
      await admin.query("select pg_advisory_unlock(424242)");
    }
  });
}

export type OwnDatabase = {
  /** The connection the product's own code is given. */
  pool: pg.Pool;
  /** The product's database layer over that connection. */
  db: ReturnType<typeof createDatabase>;
  /** A plain query, for setting up a situation and reading what came of it. */
  q: <R = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<R[]>;
  /** Drops the database. */
  close: () => Promise<void>;
};

/** A fresh database, holding every migration and no rows, for one test file. */
export async function ownDatabase(label: string): Promise<OwnDatabase> {
  await template();
  const name = `lms_rules_${label.replace(/[^a-z0-9]/gi, "_").toLowerCase()}_${process.pid}_${Date.now() % 100000}`;
  await asAdmin((admin) => admin.query(`create database ${name} template ${TEMPLATE}`));
  const pool = new pg.Pool({ connectionString: on(name), max: 4 });
  const db = createDatabase(pool);
  return {
    pool,
    db,
    q: async (text, params = []) => (await pool.query(text, params)).rows,
    close: async () => {
      await pool.end();
      // The server's own upkeep (autovacuum) can be on the database for a moment, and the test account may not end
      // it, so the drop is tried again shortly after.
      for (let attempt = 1; ; attempt++) {
        try {
          await asAdmin((admin) => admin.query(`drop database if exists ${name} with (force)`));
          return;
        } catch (error) {
          if (attempt >= 10 || !/permission denied to terminate/i.test(String(error))) throw error;
          await new Promise((done) => setTimeout(done, 500));
        }
      }
    },
  };
}

/** Whether this run has a database server for the tests that need one (test plan BD14). */
export const hasDatabase = Boolean(process.env.TEST_DATABASE_URL);
