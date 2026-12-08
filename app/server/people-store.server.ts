import { and, eq, getTableName, inArray, or, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { personSearch, user } from "~/db/schema";
import { logError } from "~/server/log";
import { isSealedPersonal, sealPersonal, searchHash, searchHashes, siteSecret } from "./crypto.server";
import type { Database } from "./db";
import {
  ERASED_DOMAIN,
  indexTexts,
  isErasedAddress,
  nameWords as nameWordsOf,
  normalEmail,
} from "./person-index.ts";

export { ERASED_DOMAIN, nameWords, normalEmail } from "./person-index.ts";

/**
 * People's names and email addresses are stored encrypted (ASVS 6.1.1, decision 0059). Every step that stores
 * them goes through `sealedPerson` and `reindexPeople`; every lookup by address goes through `emailIs`; every
 * search goes through `peopleMatching`; lists in name order are sorted here with `byName`, after the database
 * layer has opened the names (app/server/db.ts). Rows stored before this are still read and found as they are,
 * until the site's hourly jobs encrypt them (`encryptPlainPeople`).
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

/** The hash of an address, as `user.email_hash` keeps it. */
export const emailHashOf = (email: string, secret = siteSecret()) =>
  searchHash(secret, `e:${normalEmail(email)}`);

/** The hashes to look an address up by: the current secret's, and the previous one's while it is being changed. */
export const emailHashesOf = (email: string) => searchHashes(siteSecret(), `e:${normalEmail(email)}`);

/** The hash of another system's reference for a person (`integration_people.ref_hash`), exactly as given. */
export const refHashOf = (ref: string, secret = siteSecret()) => searchHash(secret, `r:${ref}`);
export const refHashesOf = (ref: string) => searchHashes(siteSecret(), `r:${ref}`);

/**
 * A name and an address ready to store: each encrypted, and the address's hash beside it. An erased person's
 * placeholder address is not anyone's, so it is kept as it is. Only the parts given are returned.
 */
export async function sealedPerson(input: { name?: string; email?: string }, secret = siteSecret()) {
  const out: { name?: string; email?: string; emailHash?: string | null } = {};
  if (input.name !== undefined) out.name = await sealPersonal(secret, input.name);
  if (input.email !== undefined) {
    const email = input.email;
    // An erased person can never be found by address again: no hash is kept.
    out.email = isErasedAddress(email) ? email : await sealPersonal(secret, email);
    out.emailHash = isErasedAddress(email) ? null : await emailHashOf(email, secret);
  }
  return out;
}

/**
 * Writes the search index again for these people from what is stored for them now. Called after every change to
 * a name or address, in the same transaction as the change.
 */
export async function reindexPeople(
  db: Db,
  userIds: readonly string[],
  secret = siteSecret(),
): Promise<void> {
  if (userIds.length === 0) return;
  const rows = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.id, [...userIds]));
  await db.delete(personSearch).where(inArray(personSearch.userId, [...userIds]));
  const values: { userId: string; hash: string }[] = [];
  for (const r of rows) {
    // A value that could not be opened is left out of the index rather than indexed in its sealed form; an erased
    // person is not in it at all.
    if (isSealedPersonal(r.name) || isSealedPersonal(r.email) || isErasedAddress(r.email)) continue;
    for (const text of new Set(indexTexts(r.name, r.email)))
      values.push({ userId: r.id, hash: await searchHash(secret, text) });
  }
  for (let i = 0; i < values.length; i += 1000)
    await db
      .insert(personSearch)
      .values(values.slice(i, i + 1000))
      .onConflictDoNothing();
}

/** Rows stored before encryption, still read as they are until the hourly jobs reach them. */
const plain = (column: AnyPgColumn) => sql`${column} not like 'pd:%'`;

/** A column written out with its table, so it means the same inside a sub-query; both names come from the schema. */
const qualified = (c: AnyPgColumn | SQL) =>
  "table" in c ? sql`${sql.identifier(getTableName(c.table))}.${sql.identifier(c.name)}` : c;

/** The condition for the account with this address, whatever its case (one address is one account). */
export async function emailIs(
  email: string,
  column: { hash: AnyPgColumn; email: AnyPgColumn } = PEOPLE,
): Promise<SQL> {
  const normal = normalEmail(email);
  const hashes = await searchHashes(siteSecret(), `e:${normal}`);
  return or(
    inArray(column.hash, hashes),
    and(plain(column.email), sql`lower(${column.email}) = ${normal}`),
  ) as SQL;
}

/** The condition for the accounts with any of these addresses. */
export async function emailIn(emails: readonly string[]): Promise<SQL> {
  const normal = [...new Set(emails.map(normalEmail))];
  if (normal.length === 0) return sql`false`;
  const hashes: string[] = [];
  for (const e of normal) hashes.push(...(await searchHashes(siteSecret(), `e:${e}`)));
  return or(
    inArray(user.emailHash, hashes),
    and(plain(user.email), inArray(sql`lower(${user.email})`, normal)),
  ) as SQL;
}

const PEOPLE = { hash: user.emailHash, email: user.email };

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The condition for people a search finds (decision 0059): a whole email address, an email domain (with or
 * without its "@"), or every word typed found among the words of their name. Whole words, not parts of words:
 * the index holds keyed hashes of words, never the words. `idColumn` is the column holding the person's id.
 */
export async function peopleMatching(words: string, column: AnyPgColumn | SQL = user.id): Promise<SQL> {
  const idColumn = qualified(column);
  const q = words.trim().slice(0, 80);
  const secret = siteSecret();
  const has = (hashes: string[]) =>
    sql`exists (select 1 from person_search ps where ps.user_id = ${idColumn} and ps.hash in (${sql.join(
      hashes.map((h) => sql`${h}`),
      sql`, `,
    )}))`;
  const ways: SQL[] = [];
  const typed = q.toLowerCase();
  if (/^[^\s@]+@[^\s@]+$/.test(typed)) ways.push(has(await searchHashes(secret, `e:${typed}`)));
  const domain = typed.replace(/^@/, "");
  if (/^[^\s@]+\.[^\s@]+$/.test(domain)) ways.push(has(await searchHashes(secret, `d:${domain}`)));
  const each = nameWordsOf(q);
  if (each.length > 0) {
    const all: SQL[] = [];
    for (const w of each) all.push(has(await searchHashes(secret, `n:${w}`)));
    ways.push(and(...all) as SQL);
  }
  // Rows stored before encryption are matched as they always were, until the hourly jobs encrypt them.
  const like = `%${escapeLike(q)}%`;
  ways.push(
    sql`exists (select 1 from "user" pu where pu.id = ${idColumn} and pu.name not like 'pd:%' and pu.email not like 'pd:%' and (pu.name ilike ${like} or pu.email ilike ${like}))`,
  );
  return or(...ways) as SQL;
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** Compares two names as a person reads them: case and accents aside. */
export const compareNames = (a: string | null | undefined, b: string | null | undefined) =>
  collator.compare(a ?? "", b ?? "");

/** Compares two values a list is sorted by, as SQL's ascending order would: nothing first, numbers as numbers. */
export function compareKeys(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  return collator.compare(String(a), String(b));
}

/** Rows in name order (then by address), as `order by lower(name)` gave when names were stored in the clear. */
export function byName<T>(
  rows: T[],
  name: (r: T) => string | null | undefined,
  email?: (r: T) => string | null | undefined,
): T[] {
  return rows.sort(
    (a, b) => compareNames(name(a), name(b)) || (email ? compareNames(email(a), email(b)) : 0),
  );
}

/**
 * Encrypts names and addresses stored before encryption, in batches, and indexes them (decision 0059). Run by the
 * hourly jobs; running it again changes nothing once every row is done. Given `until` (a time in milliseconds), it
 * stops there and leaves the rest for the next run. Returns how many people it encrypted.
 */
export async function encryptPlainPeople(
  db: Database,
  secret = siteSecret(),
  batch = 500,
  until?: number,
): Promise<number> {
  let done = 0;
  for (;;) {
    // A run stops at its deadline and the next run carries on, so the hourly jobs always finish (stress test, DG2).
    if (until !== undefined && Date.now() >= until) return done;
    const rows = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(
        or(
          and(plain(user.name), sql`${user.email} not like ${`%@${ERASED_DOMAIN}`}`),
          and(plain(user.email), sql`${user.email} not like ${`%@${ERASED_DOMAIN}`}`),
          and(sql`${user.emailHash} is null`, sql`${user.email} not like ${`%@${ERASED_DOMAIN}`}`),
        ),
      )
      .limit(batch);
    if (rows.length === 0) return done;
    let changedNow = 0;
    const changedIds: string[] = [];
    for (const r of rows) {
      if (until !== undefined && Date.now() >= until) break;
      // The database layer has opened any part already encrypted, so each row is sealed from what it says.
      if (isSealedPersonal(r.name) || isSealedPersonal(r.email)) continue;
      const sealed = await sealedPerson({ name: r.name, email: r.email }, secret);
      if (isErasedAddress(r.email)) sealed.name = r.name;
      const changed = await db
        .update(user)
        .set(sealed)
        .where(eq(user.id, r.id))
        .returning({ id: user.id })
        .catch((e: unknown) => {
          // Two plain rows with the same address in different case: the second is left for an administrator.
          logError("A person's details could not be encrypted: another account has the same address.", e, {
            userId: r.id,
          });
          return [];
        });
      if (changed.length) {
        changedIds.push(r.id);
        changedNow++;
      }
    }
    // One search-index write for the whole batch rather than one a person.
    await reindexPeople(db, changedIds, secret);
    done += changedNow;
    // Rows that cannot be done (unreadable, or a clashing address) are left, so the loop ends.
    if (changedNow === 0 || rows.length < batch) return done;
  }
}

type AuthAdapter = ReturnType<ReturnType<typeof import("better-auth/adapters/drizzle").drizzleAdapter>>;
type AuthWhere = {
  field: string;
  value: unknown;
  operator?: string;
  connector?: "AND" | "OR";
  mode?: string;
};

/** The ids of the accounts with this address, found as everywhere else (`emailIs`). */
async function idsWithEmail(db: Db, email: string): Promise<string[]> {
  return (
    await db
      .select({ id: user.id })
      .from(user)
      .where(await emailIs(email))
  ).map((r) => r.id);
}

/**
 * The sign-in library's own database steps for accounts, made to fit encrypted names and addresses (decision
 * 0059): a look-up by address finds the account by its hash, a new or changed name or address is stored encrypted
 * and indexed. What it reads back is opened by the database layer, so the library sees people as they are.
 */
export function sealingAdapter<F extends (options: never) => AuthAdapter>(factory: F, db: Database): F {
  // Inside the library's transaction, people are indexed once it has committed, when their row can be seen.
  const wrap = (a: AuthAdapter, pending?: string[]): AuthAdapter => {
    const reindex = async (ids: string[]) => {
      if (pending) pending.push(...ids);
      else await reindexPeople(db, ids);
    };
    const where = async (model: string, w?: AuthWhere[]) => {
      if (model !== "user" || !w) return w;
      const out: AuthWhere[] = [];
      for (const c of w) {
        if (c.field !== "email") {
          out.push(c);
          continue;
        }
        const emails = (Array.isArray(c.value) ? c.value : [c.value]).map(String);
        const ids: string[] = [];
        for (const e of emails) ids.push(...(await idsWithEmail(db, e)));
        out.push({ field: "id", operator: "in", value: ids.length ? ids : ["-"], connector: c.connector });
      }
      return out;
    };
    const seal = async (model: string, data: Record<string, unknown>) => {
      // A sign-in link's record names the address it was sent to: stored encrypted, opened when read.
      if (model === "verification" && typeof data.value === "string" && !isSealedPersonal(data.value))
        return { ...data, value: await sealPersonal(siteSecret(), data.value) };
      if (model !== "user") return data;
      const next = { ...data };
      if (typeof data.name === "string" || typeof data.email === "string")
        Object.assign(
          next,
          await sealedPerson({
            ...(typeof data.name === "string" ? { name: data.name } : {}),
            ...(typeof data.email === "string" ? { email: normalEmail(data.email) } : {}),
          }),
        );
      return next;
    };
    const touches = (model: string, data: Record<string, unknown>) =>
      model === "user" && (typeof data.name === "string" || typeof data.email === "string");
    const reindexWhere = async (w: AuthWhere[] | undefined) => {
      const ids = (
        await a.findMany<{ id: string }>({ model: "user", where: w as never, select: ["id"] })
      ).map((r) => r.id);
      await reindex(ids);
    };
    return {
      ...a,
      async create(data) {
        const made = await a.create({ ...data, data: (await seal(data.model, data.data)) as never });
        if (touches(data.model, data.data)) await reindex([(made as { id: string }).id]);
        return made;
      },
      async findOne(data) {
        return a.findOne({ ...data, where: (await where(data.model, data.where)) as never });
      },
      async findMany(data) {
        return a.findMany({ ...data, where: (await where(data.model, data.where)) as never });
      },
      async count(data) {
        return a.count({ ...data, where: (await where(data.model, data.where)) as never });
      },
      async update(data) {
        const w = (await where(data.model, data.where)) as never;
        const done = await a.update({ ...data, where: w, update: await seal(data.model, data.update) });
        if (touches(data.model, data.update)) await reindexWhere(w);
        return done;
      },
      async updateMany(data) {
        const w = (await where(data.model, data.where)) as never;
        const done = await a.updateMany({ ...data, where: w, update: await seal(data.model, data.update) });
        if (touches(data.model, data.update)) await reindexWhere(w);
        return done;
      },
      async delete(data) {
        return a.delete({ ...data, where: (await where(data.model, data.where)) as never });
      },
      async deleteMany(data) {
        return a.deleteMany({ ...data, where: (await where(data.model, data.where)) as never });
      },
      async consumeOne(data) {
        return a.consumeOne({ ...data, where: (await where(data.model, data.where)) as never });
      },
      async incrementOne(data) {
        return a.incrementOne({ ...data, where: (await where(data.model, data.where)) as never });
      },
      async transaction(callback) {
        const ids: string[] = [];
        const out = await a.transaction((trx) => callback(wrap(trx as AuthAdapter, ids) as never));
        await reindex(ids);
        return out;
      },
    } as AuthAdapter;
  };
  return ((options: never) => wrap(factory(options))) as F;
}
