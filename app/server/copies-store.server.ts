import { sql } from "drizzle-orm";
import { Seal } from "~/db/sealed";
import { COPY_PLACES } from "./copy-places.ts";
import { isSealedPersonal, siteSecret } from "./crypto.server";
import { type Database, sealLeaves } from "./db";
import { emailHashOf, refHashOf } from "./people-store.server";

/**
 * Copies of people's names and email addresses kept by other records (ASVS 6.1.1, decision 0059): the audit log,
 * the email log, help, reviews, the change history, purchases and what other systems are told and keep. Every new
 * copy is stored encrypted by the database layer (`sealedText`, `sealedLeaves` in app/db/sealed.ts); this module
 * encrypts the ones stored before, in batches run by the hourly jobs, and fills in the hashes they are found by.
 */

const q = (name: string) => sql.identifier(name);

/** Text not yet encrypted: anything but nothing and an empty value, which say nothing about anyone. */
const plainText = (c: string) => sql`(${q(c)} is not null and ${q(c)} <> '' and ${q(c)} not like 'pd%')`;

/**
 * A JSON value with text not yet encrypted. The ids and kinds it is looked up by stay readable (`keptClear`), so a
 * value is checked in the server; in SQL, one whose every piece of text is encrypted or an id cannot be told from
 * one that is not, so the hourly jobs go through each table once, by its keys, and remember how far they got.
 */
const PROGRESS = "copies-encrypted";

async function tableExists(db: Database, table: string): Promise<boolean> {
  const r = (await db.execute(
    sql`select to_regclass(${`public.${table}`}) is not null as ok`,
  )) as unknown as {
    rows: { ok: boolean }[];
  };
  return Boolean(r.rows[0]?.ok);
}

async function progress(db: Database): Promise<Record<string, string | true>> {
  const r = (await db.execute(sql`select value from site_state where key = ${PROGRESS}`)) as unknown as {
    rows: { value: Record<string, string | true> }[];
  };
  return r.rows[0]?.value ?? {};
}

async function saveProgress(db: Database, value: Record<string, string | true>) {
  await db.execute(
    sql`insert into site_state (key, value, updated_at) values (${PROGRESS}, ${JSON.stringify(value)}::jsonb, now())
        on conflict (key) do update set value = excluded.value, updated_at = now()`,
  );
}

/**
 * Encrypts the copies stored before encryption: every text column's plain values, then each JSON column once
 * through, `batch` rows at a time and at most `limit` rows a run, so a large log is done over a few hours. Then
 * fills in the hashes emails, purchases and other systems' references are found by. Running it again changes
 * nothing once every row is done. Returns how many rows it changed.
 */
export async function encryptPlainCopies(
  db: Database,
  batch = 500,
  limit = 20_000,
  until?: number,
): Promise<number> {
  const secret = siteSecret();
  let done = 0;
  const late = () => until !== undefined && Date.now() >= until;
  const at = await progress(db);
  for (const p of COPY_PLACES) {
    if (!(await tableExists(db, p.table))) continue;
    const keyList = sql.join(
      p.keys.map((k) => q(k)),
      sql`, `,
    );
    const match = (row: Record<string, unknown>) =>
      sql.join(
        p.keys.map((k) => sql`${q(k)}::text = ${String(row[k])}`),
        sql` and `,
      );
    // Text: a plain value is found in SQL, so each pass picks up where the last left off.
    for (const c of p.text ?? []) {
      for (let n = 0; n < limit; n += batch) {
        if (late()) return done;
        const found = (await db.execute(
          sql`select ${keyList}, ${q(c)} as v from ${q(p.table)} where ${plainText(c)} limit ${batch}`,
        )) as unknown as { rows: Record<string, unknown>[] };
        for (const row of found.rows) {
          const v = row.v;
          if (typeof v !== "string" || isSealedPersonal(v)) continue;
          await db.execute(
            sql`update ${q(p.table)} set ${q(c)} = ${new Seal(v, false)} where ${match(row)} and ${q(c)} = ${v}`,
          );
          done++;
        }
        if (found.rows.length < batch) break;
      }
    }
    // JSON: once through the table, by its keys.
    for (const c of p.json ?? []) {
      const mark = `${p.table}.${c}`;
      if (at[mark] === true) continue;
      let after = typeof at[mark] === "string" ? (at[mark] as string) : null;
      const order = sql.join(
        p.keys.map((k) => sql`${q(k)}::text`),
        sql` || '|' || `,
      );
      let finished = false;
      for (let n = 0; n < limit; n += batch) {
        if (late()) break;
        const found = (await db.execute(
          sql`select ${keyList}, ${order} as cursor, ${q(c)} as v from ${q(p.table)}
              where ${q(c)} is not null${after === null ? sql`` : sql` and ${order} > ${after}`}
              order by ${order} limit ${batch}`,
        )) as unknown as { rows: Record<string, unknown>[] };
        for (const row of found.rows) {
          // The database layer has opened what was encrypted, so the value is sealed again in full: a value with
          // no text but its ids comes out the same and is left.
          const sealed = await sealLeaves(secret, row.v);
          if (JSON.stringify(sealed) !== JSON.stringify(row.v)) {
            await db.execute(
              sql`update ${q(p.table)} set ${q(c)} = ${JSON.stringify(sealed)}::jsonb where ${match(row)}`,
            );
            done++;
          }
          after = String(row.cursor);
        }
        if (found.rows.length < batch) {
          finished = true;
          break;
        }
      }
      at[mark] = finished ? true : (after ?? "");
      await saveProgress(db, at);
      // Past the deadline: the place reached is saved above, and the next run carries on from it.
      if (late()) return done;
    }
  }
  done += await fillHashes(db, batch, limit);
  return done;
}

/** The hashes stored beside encrypted addresses and references, for rows stored before they were kept. */
async function fillHashes(db: Database, batch: number, limit: number): Promise<number> {
  let done = 0;
  // An email to a person's own address takes their account's hash; any other, the hash of the address it went to.
  const linked = (await db.execute(
    sql`update email_sends s set to_hash = u.email_hash from "user" u
        where s.to_hash is null and s.user_id = u.id and u.email_hash is not null
          and (s.to_email = u.email or lower(s.to_email) = lower(u.email))`,
  )) as unknown as { rowCount?: number | null };
  done += linked.rowCount ?? 0;
  const each = async (
    table: string,
    keys: string[],
    column: string,
    hashColumn: string,
    hash: (v: string) => Promise<string>,
  ) => {
    if (!(await tableExists(db, table))) return;
    const keyList = sql.join(
      keys.map((k) => q(k)),
      sql`, `,
    );
    const tried = new Set<string>();
    for (let n = 0; n < limit; n += batch) {
      const found = (await db.execute(
        sql`select ${keyList}, ${q(column)} as v from ${q(table)}
            where ${q(hashColumn)} is null and ${q(column)} is not null limit ${batch}`,
      )) as unknown as { rows: Record<string, unknown>[] };
      const fresh = found.rows.filter((r) => !tried.has(keys.map((k) => String(r[k])).join("|")));
      for (const row of fresh) {
        tried.add(keys.map((k) => String(row[k])).join("|"));
        const v = row.v;
        if (typeof v !== "string" || isSealedPersonal(v)) continue;
        const match = sql.join(
          keys.map((k) => sql`${q(k)}::text = ${String(row[k])}`),
          sql` and `,
        );
        await db.execute(sql`update ${q(table)} set ${q(hashColumn)} = ${await hash(v)} where ${match}`);
        done++;
      }
      if (fresh.length === 0 || found.rows.length < batch) return;
    }
  };
  await each("email_sends", ["id"], "to_email", "to_hash", (v) => emailHashOf(v));
  await each("purchases", ["id"], "buyer_email", "buyer_hash", (v) => emailHashOf(v));
  await each("integration_people", ["connection_id", "user_id"], "external_ref", "ref_hash", (v) =>
    refHashOf(v),
  );
  return done;
}
