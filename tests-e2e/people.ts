import { openPersonal, searchHash } from "../app/server/crypto.server.ts";

/**
 * For browser tests that read the database directly: people's names and addresses are stored encrypted and found
 * by keyed hashes (decision 0059), so a test finds a person by address with these, as the site does. The secret is
 * the test site's own (playwright.config.ts).
 */
export const E2E_SECRET = "e2e-test-secret-that-is-long-enough-0123456789"; // gitleaks:allow (test-only value)

const literal = (v: string) => `'${v.replace(/'/g, "''")}'`;
const col = (alias: string | undefined, c: string) => (alias ? `${alias}.${c}` : `"user".${c}`);

/** SQL for "this person's address is …", for a row stored encrypted or in the clear. */
export async function emailIs(email: string, alias?: string, secret = E2E_SECRET): Promise<string> {
  const e = email.trim().toLowerCase();
  return `(${col(alias, "email_hash")} = ${literal(await searchHash(secret, `e:${e}`))} or ${literal(e)} = lower(${col(alias, "email")}))`;
}

/** The rows of a direct query with names and addresses opened, as the site reads them. */
export async function opened<T extends Record<string, unknown>>(
  rows: T[],
  secret = E2E_SECRET,
): Promise<T[]> {
  // Inside JSON too: the text of the audit log's and the email log's details is encrypted piece by piece. A value
  // another site's secret sealed (the visitor demo's) is left as it is.
  for (const r of rows)
    for (const k of Object.keys(r)) (r as Record<string, unknown>)[k] = await openDeep(r[k], secret);
  return rows;
}

/**
 * A query as the browser tests write it, with each look-up of a person by address (`email = $1`, `email = 'a@b'`,
 * `lower(email) = …`, `email = any($1)`, `email in ($1, 'a@b')`, `email like '%@domain'`) also matching the keyed
 * hash the site keeps for an encrypted address (decision 0059), so a test finds people the site made as well as those
 * it seeded. The site's hourly jobs encrypt seeded people too, so in a long run every look-up needs it.
 */
export async function findingEncrypted(
  query: string,
  params: unknown[],
  secret = E2E_SECRET,
): Promise<string> {
  const hash = (text: string) => searchHash(secret, text);
  const parts: string[] = [];
  const re =
    /(\b[a-z_]\w*\.)?(?:lower\()?("?)\bemail\2\)? = (?:lower\()?(\$\d+|'[^']*')\)?|(\b[a-z_]\w*\.)?("?)\bemail\5 = any\((\$\d+)\)|(\b[a-z_]\w*\.)?("?)\bemail\8 like '%@([^'%]+)'|(\b[a-z_]\w*\.)?("?)\bemail\11 in \(((?:\s*(?:\$\d+|'[^']*')\s*,?)+)\)/gi;
  let last = 0;
  for (const m of query.matchAll(re)) {
    parts.push(query.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    if (m[3]) {
      const v = m[3].startsWith("$") ? String(params[Number(m[3].slice(1)) - 1] ?? "") : m[3].slice(1, -1);
      parts.push(
        `(${m[0]} or ${m[1] ?? ""}email_hash = ${literal(await hash(`e:${v.trim().toLowerCase()}`))})`,
      );
    } else if (m[6]) {
      const list = (params[Number(m[6].slice(1)) - 1] as string[] | undefined) ?? [];
      const hashes = await Promise.all(list.map((v) => hash(`e:${String(v).trim().toLowerCase()}`)));
      parts.push(
        `(${m[0]} or ${m[4] ?? ""}email_hash = any(array[${hashes.map(literal).join(", ") || "null"}]::text[]))`,
      );
    } else if (m[12]) {
      const list = [...m[12].matchAll(/\$(\d+)|'([^']*)'/g)].map((v) =>
        v[1] ? String(params[Number(v[1]) - 1] ?? "") : (v[2] as string),
      );
      const hashes = await Promise.all(list.map((v) => hash(`e:${v.trim().toLowerCase()}`)));
      parts.push(`(${m[0]} or ${m[10] ?? ""}email_hash in (${hashes.map(literal).join(", ")}))`);
    } else {
      const d = await hash(`d:${String(m[9]).toLowerCase()}`);
      parts.push(
        `(${m[0]} or ${m[7] ?? ""}id in (select user_id from person_search where hash = ${literal(d)}))`,
      );
    }
  }
  parts.push(query.slice(last));
  return parts.join("");
}

/** A value with every encrypted piece in it opened, inside JSON too, as the site's database layer does. */
async function openDeep(v: unknown, secret: string): Promise<unknown> {
  if (typeof v === "string") {
    const o = await openPersonal(secret, v);
    return o === undefined ? v : o;
  }
  if (Array.isArray(v)) return Promise.all(v.map((x) => openDeep(x, secret)));
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = await openDeep(x, secret);
    return out;
  }
  return v;
}

/**
 * The rows of a table that a plain condition picks, opened in full, and then those `test` keeps: SQL cannot read
 * text stored encrypted (decision 0059), such as the audit log's target or an email's address, so a test picks
 * rows by them here. `ids` gives the keys of the rows kept, for a delete or an update by key.
 */
export async function rowsWhere<T = Record<string, unknown>>(
  query: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>,
  table: string,
  test: (row: Record<string, unknown>) => boolean,
  where = "true",
  params: unknown[] = [],
  secret = E2E_SECRET,
): Promise<T[]> {
  const rows = await query(`select * from ${table} where ${where}`, params);
  const out: Record<string, unknown>[] = [];
  for (const r of rows) {
    const o = (await openDeep(r, secret)) as Record<string, unknown>;
    if (test(o)) out.push(o);
  }
  return out as T[];
}
