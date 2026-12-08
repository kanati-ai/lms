import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, courses } from "~/db/schema";
import { keyEndProblem } from "~/lib/key-dates";
import type { Database } from "~/server/db";
import {
  CALL_LOG_DAYS,
  CONNECTION_PERMISSIONS,
  type ConnectionPermission,
  connectionState,
  endOfDayInLondon,
  IDEMPOTENCY_HOURS,
  isConnectionPermission,
  KEY_MAX_DAYS,
  KEY_START,
  MAX_NAME,
} from "./model";
import {
  integrationCalls,
  integrationConnections,
  integrationIdempotency,
  integrationPeople,
} from "./schema";

/**
 * Administering inbound connections (decision 43): making one with its key shown once, changing what it may do,
 * replacing its key, revoking it, and the log of its recent calls. Every change is in the audit log, never with a
 * key in it.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A new key: its visible prefix, the whole key (shown once) and its hash (kept). 256 bits of randomness. */
export async function makeKey(): Promise<{ prefix: string; key: string; hash: string }> {
  const id = [...crypto.getRandomValues(new Uint8Array(4))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const prefix = `${KEY_START}${id}`;
  const key = `${prefix}_${secret}`;
  return { prefix, key, hash: await sha256Hex(key) };
}

async function audit(db: Database, actor: Actor, action: string, target: string, details: object) {
  await db.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
}

export type ConnectionInput = {
  name: string;
  permissions: string[];
  /** "all", or the chosen course ids. */
  courses: "all" | string[];
  /** YYYY-MM-DD: the last day the key works, at most two years ahead. */
  expires: string;
};

type Clean = {
  name: string;
  permissions: ConnectionPermission[];
  courseIds: string[] | null;
  expiresAt: Date;
};

/** Checks what an administrator entered; the courses must be this site's own, not templates. */
async function clean(db: Database, input: ConnectionInput, now: Date): Promise<Result<{ value: Clean }>> {
  const name = input.name.trim().slice(0, MAX_NAME);
  if (!name) return { ok: false, message: "Give the connection a name, such as the system it's for." };
  const permissions = [...new Set(input.permissions)].filter(isConnectionPermission);
  if (permissions.length === 0) return { ok: false, message: "Choose what the connection may do." };
  let courseIds: string[] | null = null;
  if (input.courses !== "all") {
    const wanted = [...new Set(input.courses)].filter((id) => UUID.test(id));
    if (wanted.length === 0) return { ok: false, message: "Choose at least one course, or all courses." };
    const found = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(inArray(courses.id, wanted), eq(courses.isTemplate, false)));
    if (found.length !== wanted.length)
      return { ok: false, message: "One of the chosen courses is not on this site." };
    courseIds = found.map((c) => c.id).sort();
  }
  // Every key stops working on a day the administrator chooses, at most two years ahead (key-management.md).
  const problem = keyEndProblem(input.expires, now);
  if (problem) return { ok: false, message: problem };
  const expiresAt = endOfDayInLondon(input.expires);
  return { ok: true, message: "", value: { name, permissions, courseIds, expiresAt } };
}

/** The courses an administrator can limit a connection to: the site's own, not templates or archived. */
export async function coursesToChoose(db: Database) {
  return db
    .select({
      id: courses.id,
      title: courses.title,
      published: sql<boolean>`${courses.publishedVersion} is not null`,
    })
    .from(courses)
    .where(and(eq(courses.isTemplate, false), isNull(courses.archivedAt)))
    .orderBy(asc(sql`lower(${courses.title})`));
}

/** Every connection, newest first, with its state. Never its key or the key's hash. */
export async function listConnections(db: Database, now = new Date()) {
  const rows = await db
    .select({
      id: integrationConnections.id,
      name: integrationConnections.name,
      keyPrefix: integrationConnections.keyPrefix,
      permissions: integrationConnections.permissions,
      courseIds: integrationConnections.courseIds,
      expiresAt: integrationConnections.expiresAt,
      createdAt: integrationConnections.createdAt,
      keyMadeAt: integrationConnections.keyMadeAt,
      lastUsedAt: integrationConnections.lastUsedAt,
      revokedAt: integrationConnections.revokedAt,
    })
    .from(integrationConnections)
    .orderBy(desc(integrationConnections.createdAt));
  return rows.map((r) => ({ ...r, state: connectionState(r, now) }));
}

/** Makes a connection. The key is returned this once; only its hash is kept. */
export async function createConnection(
  db: Database,
  actor: Actor,
  input: ConnectionInput,
  now = new Date(),
): Promise<Result<{ id: string; key: string; prefix: string }>> {
  const c = await clean(db, input, now);
  if (!c.ok) return c;
  // A clash of the eight-character prefix is very unlikely; try again if it happens.
  for (let tries = 0; tries < 5; tries++) {
    const k = await makeKey();
    const [row] = await db
      .insert(integrationConnections)
      .values({ ...c.value, keyPrefix: k.prefix, keyHash: k.hash, createdBy: actor.id, keyMadeAt: now })
      .onConflictDoNothing()
      .returning({ id: integrationConnections.id });
    if (!row) continue;
    await audit(db, actor, "integrations.connection-created", c.value.name, {
      connectionId: row.id,
      keyPrefix: k.prefix,
      permissions: c.value.permissions,
      courseIds: c.value.courseIds ?? "all",
      expiresAt: c.value.expiresAt,
    });
    return {
      ok: true,
      id: row.id,
      key: k.key,
      prefix: k.prefix,
      message: `Connection made for ${c.value.name}. Copy the key now: it isn't shown again.`,
    };
  }
  return { ok: false, message: "The key could not be made. Try again." };
}

async function current(db: Database, id: string) {
  if (!UUID.test(id)) return null;
  const [c] = await db
    .select()
    .from(integrationConnections)
    .where(eq(integrationConnections.id, id))
    .limit(1);
  return c ?? null;
}

/** Changes a connection's name, permissions, courses or expiry. A revoked connection can't be changed. */
export async function updateConnection(
  db: Database,
  actor: Actor,
  id: string,
  input: ConnectionInput,
  now = new Date(),
): Promise<Result> {
  const before = await current(db, id);
  if (!before) return { ok: false, message: "That connection could not be found." };
  if (before.revokedAt)
    return { ok: false, message: "That connection has been revoked, so it can't be changed." };
  const c = await clean(db, input, now);
  if (!c.ok) return c;
  await db
    .update(integrationConnections)
    .set({ ...c.value, updatedAt: now })
    .where(eq(integrationConnections.id, id));
  await audit(db, actor, "integrations.connection-changed", c.value.name, {
    connectionId: id,
    keyPrefix: before.keyPrefix,
    before: {
      name: before.name,
      permissions: before.permissions,
      courseIds: before.courseIds ?? "all",
      expiresAt: before.expiresAt,
    },
    after: {
      name: c.value.name,
      permissions: c.value.permissions,
      courseIds: c.value.courseIds ?? "all",
      expiresAt: c.value.expiresAt,
    },
  });
  return { ok: true, message: `${c.value.name} is saved.` };
}

/** A new key for a connection; the old one stops working at once. The new key is returned this once. */
export async function replaceKey(
  db: Database,
  actor: Actor,
  id: string,
  now = new Date(),
): Promise<Result<{ key: string; prefix: string; name: string }>> {
  const before = await current(db, id);
  if (!before) return { ok: false, message: "That connection could not be found." };
  if (before.revokedAt) return { ok: false, message: "That connection has been revoked. Make a new one." };
  for (let tries = 0; tries < 5; tries++) {
    const k = await makeKey();
    const done = await db
      .update(integrationConnections)
      .set({ keyPrefix: k.prefix, keyHash: k.hash, keyMadeAt: now, updatedAt: now })
      .where(and(eq(integrationConnections.id, id), isNull(integrationConnections.revokedAt)))
      .returning({ id: integrationConnections.id })
      .catch((error: unknown) => {
        // The prefix is unique; a clash means try another.
        if (String((error as { code?: string })?.code) === "23505") return [];
        throw error;
      });
    if (done.length === 0) continue;
    await audit(db, actor, "integrations.key-replaced", before.name, {
      connectionId: id,
      before: before.keyPrefix,
      after: k.prefix,
    });
    return {
      ok: true,
      key: k.key,
      prefix: k.prefix,
      name: before.name,
      message: `${before.name} has a new key. The old key stopped working just now. Copy the new key now: it isn't shown again.`,
    };
  }
  return { ok: false, message: "The key could not be replaced. Try again." };
}

/** Revokes a connection: its key stops working at once, for good. What it did stays on the site. */
export async function revokeConnection(
  db: Database,
  actor: Actor,
  id: string,
  now = new Date(),
): Promise<Result> {
  if (!UUID.test(id)) return { ok: false, message: "That connection could not be found." };
  const [c] = await db
    .update(integrationConnections)
    .set({ revokedAt: now, revokedBy: actor.id, updatedAt: now })
    .where(and(eq(integrationConnections.id, id), isNull(integrationConnections.revokedAt)))
    .returning({ name: integrationConnections.name, keyPrefix: integrationConnections.keyPrefix });
  if (!c) return { ok: false, message: "That connection has already been revoked." };
  // Remembered answers are of no further use.
  await db.delete(integrationIdempotency).where(eq(integrationIdempotency.connectionId, id));
  await audit(db, actor, "integrations.connection-revoked", c.name, {
    connectionId: id,
    keyPrefix: c.keyPrefix,
  });
  return { ok: true, message: `${c.name} is revoked. Its key stopped working just now.` };
}

/** A connection's most recent calls, newest first. */
export async function recentCalls(db: Database, connectionIds: string[], perConnection = 20) {
  if (connectionIds.length === 0) return new Map<string, CallRow[]>();
  const rows = await db.execute<{
    connection_id: string;
    at: Date | string;
    method: string;
    path: string;
    status: number;
    outcome: string;
  }>(sql`
    select connection_id, at, method, path, status, outcome from (
      select *, row_number() over (partition by connection_id order by at desc) as n
      from integration_calls
      where connection_id in (${sql.join(
        connectionIds.filter((id) => UUID.test(id)).map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
    ) recent where n <= ${perConnection} order by at desc`);
  const out = new Map<string, CallRow[]>();
  for (const r of rows.rows) {
    const list = out.get(r.connection_id) ?? [];
    list.push({
      at: new Date(r.at).toISOString(),
      method: r.method,
      path: r.path,
      status: Number(r.status),
      outcome: r.outcome,
    });
    out.set(r.connection_id, list);
  }
  return out;
}
export type CallRow = { at: string; method: string; path: string; status: number; outcome: string };

/** Labels of a connection's permissions, for the page and the audit log. */
export const permissionLabels = (permissions: readonly string[]) =>
  permissions.filter(isConnectionPermission).map((p) => CONNECTION_PERMISSIONS[p].label);

// ---- Points the registry calls (decision 42) ----

/** What connections hold about a person, for their data download: the other systems' references for them. */
export async function heldAboutPerson(db: Database, userId: string) {
  const refs = await db
    .select({
      connection: integrationConnections.name,
      externalRef: integrationPeople.externalRef,
      since: integrationPeople.createdAt,
    })
    .from(integrationPeople)
    .innerJoin(integrationConnections, eq(integrationConnections.id, integrationPeople.connectionId))
    .where(eq(integrationPeople.userId, userId));
  return refs.length ? { otherSystemReferences: refs } : {};
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * A deleted person's references in other systems go with them, and so do remembered answers that name them. The
 * links from a connection to their enrolments stay, like the enrolments themselves.
 */
export async function erasePerson(tx: Tx, userId: string) {
  await tx.delete(integrationPeople).where(eq(integrationPeople.userId, userId));
  await tx.delete(integrationIdempotency).where(eq(integrationIdempotency.userId, userId));
}

/** Clears out the call log after its keeping period and remembered answers after a day. */
/**
 * Keys made before every key had an end date are given one, two years after they were made, so none works for
 * ever. Run by the hourly jobs; once every key has one, it changes nothing.
 */
export async function dateKeys(db: Database) {
  const dated = await db
    .update(integrationConnections)
    .set({ expiresAt: sql`${integrationConnections.createdAt} + make_interval(days => ${KEY_MAX_DAYS})` })
    .where(isNull(integrationConnections.expiresAt))
    .returning({ id: integrationConnections.id });
  return dated.length;
}

export async function clearOutOld(db: Database, now: Date) {
  const calls = await db
    .delete(integrationCalls)
    .where(lt(integrationCalls.at, new Date(now.getTime() - CALL_LOG_DAYS * 86_400_000)))
    .returning({ id: integrationCalls.id });
  const answers = await db
    .delete(integrationIdempotency)
    .where(lt(integrationIdempotency.createdAt, new Date(now.getTime() - IDEMPOTENCY_HOURS * 3_600_000)))
    .returning({ key: integrationIdempotency.key });
  return { connectionCalls: calls.length, connectionAnswers: answers.length };
}

/** How many connections are working now, for the Integrations page. */
export async function activeCount(db: Database, now = new Date()) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(integrationConnections)
    .where(
      and(
        isNull(integrationConnections.revokedAt),
        sql`(${integrationConnections.expiresAt} is null or ${integrationConnections.expiresAt} > ${now})`,
      ),
    );
  return r?.n ?? 0;
}
