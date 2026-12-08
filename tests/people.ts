import { searchHash } from "~/server/crypto.server";
import { openResult } from "~/server/db";
import { TEST_SITE_SECRET } from "./site-secret";

/**
 * For tests that read the database directly: people's names and addresses are stored encrypted and found by keyed
 * hashes (decision 0059), so a test finds a person by address with these, as the site does.
 */

const literal = (v: string) => `'${v.replace(/'/g, "''")}'`;
const hash = (text: string) => searchHash(TEST_SITE_SECRET, text);
const col = (alias: string | undefined, c: string) => (alias ? `${alias}.${c}` : `"user".${c}`);

/** SQL for "this person's address is …", for a row stored encrypted or in the clear. */
export async function emailIs(email: string, alias?: string): Promise<string> {
  const e = email.trim().toLowerCase();
  return `(${col(alias, "email_hash")} = ${literal(await hash(`e:${e}`))} or lower(${col(alias, "email")}) = ${literal(e)})`;
}

/** SQL for "this person's address is one of …". */
export async function emailIn(emails: string[], alias?: string): Promise<string> {
  return `(${(await Promise.all(emails.map((e) => emailIs(e, alias)))).join(" or ")} or false)`;
}

/** SQL for "this person's address is at this domain". */
export async function emailAt(domain: string, alias?: string): Promise<string> {
  const d = domain.toLowerCase();
  return `(${col(alias, "id")} in (select user_id from person_search where hash = ${literal(await hash(`d:${d}`))}) or ${col(alias, "email")} like ${literal(`%@${d}`)})`;
}

/** The rows of a direct query with names and addresses opened, as the site reads them. */
export async function opened<R extends { rows: unknown[] }>(result: R): Promise<R["rows"]> {
  return (await openResult(result)).rows;
}

/**
 * The keys of the rows whose encrypted column, opened as the site opens it, passes `test`: SQL cannot read text
 * stored encrypted (decision 0059), so a test finds such rows here and then names them by key.
 */
export async function matching(
  pool: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> },
  table: string,
  column: string,
  test: (value: string) => boolean,
  where = "true",
  key = "id",
): Promise<string[]> {
  const rows = (await opened(
    await pool.query(`select ${key}::text as k, ${column} as v from ${table} where ${where}`),
  )) as { k: string; v: unknown }[];
  return rows.filter((r) => typeof r.v === "string" && test(r.v)).map((r) => r.k);
}
