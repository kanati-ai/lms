import { drizzle } from "drizzle-orm/node-postgres";
import type { Client, Pool } from "pg";
import * as schema from "~/db/schema";
import { keptClear, Seal } from "~/db/sealed";
import {
  isSealedPersonal,
  openPersonal,
  sealPersonal,
  sealPersonalJson,
  siteSecret,
  siteSecretIfSet,
} from "./crypto.server";

/** How many sealed values are opened at the same time. */
const OPEN_AT_ONCE = 1000;

/**
 * Opens every sealed personal value a query returns (people's names and email addresses, decision 0059), in rows
 * as arrays or objects and inside JSON the database built. A value that cannot be opened is left sealed, so it can
 * never pass for someone else's; the failure is in the site's log.
 */
async function openValues(value: unknown, secret: string): Promise<unknown> {
  // Every sealed value in the result is found first, then each different one is opened once, many at a time: a
  // report joins a person's row to each of their enrolments, so the same name can appear hundreds of thousands of
  // times in one result.
  const places: { holder: Record<string | number, unknown>; key: string | number; sealed: string }[] = [];
  const find = (holder: Record<string | number, unknown>, key: string | number) => {
    const v = holder[key];
    if (isSealedPersonal(v)) places.push({ holder, key, sealed: v as string });
    else if (Array.isArray(v))
      for (let i = 0; i < v.length; i++) find(v as unknown as Record<number, unknown>, i);
    else if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype)
      for (const k of Object.keys(v)) find(v as Record<string, unknown>, k);
  };
  const root = { value };
  find(root, "value");
  const distinct = [...new Set(places.map((p) => p.sealed))];
  const opened = new Map<string, unknown>();
  for (let i = 0; i < distinct.length; i += OPEN_AT_ONCE) {
    const part = distinct.slice(i, i + OPEN_AT_ONCE);
    const plain = await Promise.all(part.map((s) => openPersonal(secret, s)));
    part.forEach((s, j) => {
      opened.set(s, plain[j]);
    });
  }
  const used = new Set<string>();
  for (const p of places) {
    const plain = opened.get(p.sealed);
    if (plain === undefined) continue;
    // A JSON value opened more than once is given to each place as its own copy, so changing one changes no other.
    p.holder[p.key] =
      plain && typeof plain === "object" && used.has(p.sealed) ? structuredClone(plain) : plain;
    used.add(p.sealed);
  }
  return root.value;
}

/** Opens the sealed personal values in a query's result, as the database layer does for every query. */
export async function openResult<T>(result: T): Promise<T> {
  const secret = siteSecretIfSet();
  if (!secret) return result;
  for (const r of Array.isArray(result) ? result : [result])
    if (r && typeof r === "object" && Array.isArray((r as { rows?: unknown }).rows))
      await openValues((r as { rows: unknown[] }).rows, secret);
  return result;
}

/**
 * A record with each piece of text in it encrypted on its own, except under the names it is looked up by
 * (`keptClear`), and text already encrypted. Numbers, yes or no values and the record's shape are left as they are.
 */
export async function sealLeaves(secret: string, value: unknown, clear = false): Promise<unknown> {
  if (typeof value === "string")
    return clear || isSealedPersonal(value) ? value : sealPersonal(secret, value);
  if (Array.isArray(value)) return Promise.all(value.map((v) => sealLeaves(secret, v, clear)));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      out[k] = await sealLeaves(secret, v, keptClear(k));
    return out;
  }
  if (value instanceof Date) return clear ? value.toISOString() : sealPersonal(secret, value.toISOString());
  return value;
}

/**
 * Encrypts each value written to a sealed column (app/db/sealed.ts) before the query is sent, so no result is ever
 * sent to the database in the clear. Without the site's secret nothing is sent at all.
 */
async function sealParams(args: unknown[]): Promise<unknown[]> {
  const seal = async (v: unknown) => {
    if (!(v instanceof Seal)) return v;
    if (v.leaves)
      return v.value === null || v.value === undefined
        ? null
        : JSON.stringify(await sealLeaves(siteSecret(), v.value));
    // Text already encrypted (copied from another record) is stored as it is.
    if (!v.json && isSealedPersonal(v.value)) return v.value;
    const sealed = await sealPersonalJson(siteSecret(), v.value);
    return v.json ? JSON.stringify(sealed) : sealed;
  };
  const sealAll = async (list: unknown[]) =>
    list.some((v) => v instanceof Seal) ? Promise.all(list.map(seal)) : list;
  const out = [...args];
  if (Array.isArray(out[1])) out[1] = await sealAll(out[1]);
  const config = out[0] as { values?: unknown[] } | undefined;
  if (config && typeof config === "object" && Array.isArray(config.values))
    out[0] = { ...config, values: await sealAll(config.values) };
  return out;
}

type Queryer = { query: (...args: unknown[]) => unknown };

function openingQuery<C extends object>(client: C): C {
  return new Proxy(client, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop === "query" && typeof value === "function")
        return (...args: unknown[]) => {
          // A call with a callback, or a stream, is passed on as it is: the site's own queries return promises.
          if (
            typeof args[args.length - 1] === "function" ||
            typeof (args[0] as { submit?: unknown })?.submit === "function"
          )
            return (value as Queryer["query"]).apply(target, args);
          return sealParams(args).then((sealed) =>
            Promise.resolve((value as Queryer["query"]).apply(target, sealed)).then(openResult),
          );
        };
      // A pool's connection, as a transaction takes one, opens values in the same way.
      if (prop === "connect" && typeof value === "function")
        return (...args: unknown[]) => {
          const out = (value as (...a: unknown[]) => unknown).apply(target, args);
          return out && typeof (out as Promise<unknown>).then === "function"
            ? (out as Promise<unknown>).then((c) => (c && typeof c === "object" ? openingQuery(c) : c))
            : out;
        };
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Wraps a PostgreSQL pool (Node.js) or a per-request client (Cloudflare Hyperdrive). */
export function createDatabase(client: Pool | Client) {
  return drizzle({ client: openingQuery(client), schema });
}

export type Database = ReturnType<typeof createDatabase>;
