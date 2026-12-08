import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import {
  auditEvents,
  courses,
  scormPackages,
  user,
  xapiConnections,
  xapiForwarding,
  xapiStatements,
} from "~/db/schema";
import { endOfDayInLondon, KEY_MAX_DAYS, keyEndProblem } from "~/lib/key-dates";
import { encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { typedAddressProblem } from "~/server/outgoing";

export { filtersFromParams, type RecordFilters, VERB_NAMES } from "~/config/xapi-records";

import { type RecordFilters, verbName } from "~/config/xapi-records";
import { peopleMatching } from "~/server/people-store.server";
import { isObj, type Obj, VERBS } from "./statements";
import { randomSecret, sha256 } from "./store.server";

/**
 * Administering the record store (decision 0016): seeing and exporting statements, how questions were answered,
 * connections for other learning tools, and forwarding a copy to another record store.
 */

const langOf = (m: unknown) =>
  isObj(m) ? String(m["en-GB"] ?? m["en-US"] ?? m.en ?? Object.values(m)[0] ?? "") : "";

export type RecordRow = {
  id: string;
  stored: string;
  person: string;
  verb: string;
  object: string;
  result: string;
  source: string;
};

async function conditions(f: RecordFilters) {
  const conds = [eq(xapiStatements.voided, false)];
  if (!f.previews) conds.push(eq(xapiStatements.preview, false));
  if (f.verb) conds.push(eq(xapiStatements.verbId, f.verb));
  if (f.activity)
    conds.push(
      or(
        eq(xapiStatements.objectId, f.activity),
        ilike(xapiStatements.objectId, `${f.activity.replace(/[%_]/g, "")}%`),
      ) as never,
    );
  if (f.from) conds.push(gte(xapiStatements.stored, new Date(`${f.from}T00:00:00Z`)));
  if (f.to) conds.push(lte(xapiStatements.stored, new Date(`${f.to}T23:59:59.999Z`)));
  if (f.person) {
    const like = `%${f.person.replace(/[%_]/g, "")}%`;
    // A person by whole words of their name or their address, which are stored encrypted (decision 0059).
    conds.push(
      or(
        await peopleMatching(f.person, xapiStatements.userId),
        ilike(xapiStatements.actorKey, like),
      ) as never,
    );
  }
  return and(...conds);
}

const verbOfS = (s: Obj) => (isObj(s.verb) ? String(s.verb.id) : "");

/** A choice question's answer as its words, from the question's own definition (else as sent). */
function answerText(def: Obj, response: string): string {
  const choices = Array.isArray(def.choices) ? def.choices : [];
  const words = response
    .split("[,]")
    .map((id) => {
      const c = choices.find((x) => isObj(x) && x.id === id);
      return c && isObj(c) ? langOf(c.description) : id;
    })
    .join(", ");
  return words.slice(0, 200);
}

/** Names for activities this site launched (a course item, or a preview of a package), by their address. */
export async function activityNames(
  db: Database,
  baseURL: string,
  ids: string[],
): Promise<Map<string, string>> {
  const prefix = `${baseURL.replace(/\/$/, "")}/xapi/activity/`;
  const names = new Map<string, string>();
  const courseIds = new Set<string>();
  const packageIds = new Set<string>();
  const uuid = /^[0-9a-f-]{36}$/;
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue;
    const [a, b] = id.slice(prefix.length).split("/");
    if (a === "preview" && b && uuid.test(b)) packageIds.add(b);
    else if (a && uuid.test(a)) courseIds.add(a);
  }
  const titles = new Map<string, string>();
  if (courseIds.size)
    for (const c of await db
      .select({ id: courses.id, title: courses.title })
      .from(courses)
      .where(inArray(courses.id, [...courseIds])))
      titles.set(c.id, c.title);
  if (packageIds.size)
    for (const p of await db
      .select({ id: scormPackages.id, title: scormPackages.title })
      .from(scormPackages)
      .where(inArray(scormPackages.id, [...packageIds])))
      titles.set(p.id, `${p.title} (preview)`);
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue;
    const [a, b, c] = id.slice(prefix.length).split("/");
    const title = a === "preview" ? titles.get(b ?? "") : titles.get(a ?? "");
    if (title) names.set(id, (a === "preview" ? c : b && c) ? `${title}: the whole course` : title);
  }
  return names;
}

function describeStatement(
  s: Obj,
  name: string | null,
  source: string,
  names?: Map<string, string>,
): Omit<RecordRow, "id" | "stored"> {
  const actor = isObj(s.actor) ? s.actor : {};
  const person =
    name ||
    String(actor.name ?? "") ||
    String(actor.mbox ?? "").replace(/^mailto:/, "") ||
    "Someone not on this site";
  const obj = isObj(s.object) ? s.object : {};
  const def = isObj(obj.definition) ? obj.definition : {};
  const r = isObj(s.result) ? s.result : {};
  const score = isObj(r.score) ? r.score : null;
  const bits = [
    typeof r.success === "boolean"
      ? verbOfS(s) === VERBS.answered
        ? r.success
          ? "right"
          : "wrong"
        : r.success
          ? "passed"
          : "failed"
      : "",
    typeof r.completion === "boolean" && r.completion ? "complete" : "",
    score && typeof score.scaled === "number"
      ? `${Math.round(score.scaled * 100)}%`
      : score && typeof score.raw === "number"
        ? `score ${score.raw}`
        : "",
    typeof r.response === "string" ? `answered "${answerText(def, r.response)}"` : "",
  ].filter(Boolean);
  return {
    person,
    verb: verbName(isObj(s.verb) ? String(s.verb.id) : "", isObj(s.verb) ? s.verb.display : undefined),
    object: langOf(def.name) || names?.get(String(obj.id ?? "")) || String(obj.id ?? obj.objectType ?? ""),
    result: bits.join(", "),
    source,
  };
}

/** Statements for the Learning records page and its exports, newest first. */
export async function listRecords(
  db: Database,
  baseURL: string,
  f: RecordFilters,
  limit: number,
  offset = 0,
  /** Newest first, as the record store keeps them, or oldest first. */
  oldest = false,
) {
  const where = await conditions(f);
  const rows = await db
    .select({
      id: xapiStatements.id,
      stored: xapiStatements.stored,
      statement: xapiStatements.statement,
      name: user.name,
      email: user.email,
      sessionId: xapiStatements.sessionId,
      connection: xapiConnections.name,
    })
    .from(xapiStatements)
    .leftJoin(user, eq(user.id, xapiStatements.userId))
    .leftJoin(xapiConnections, eq(xapiConnections.id, xapiStatements.connectionId))
    .where(where)
    .orderBy(
      ...(oldest
        ? [asc(xapiStatements.stored), asc(xapiStatements.id)]
        : [desc(xapiStatements.stored), desc(xapiStatements.id)]),
    )
    .limit(limit)
    .offset(offset);
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(xapiStatements)
    .leftJoin(user, eq(user.id, xapiStatements.userId))
    .where(where);
  const names = await activityNames(
    db,
    baseURL,
    rows.map((r) => String(((r.statement as Obj).object as Obj | undefined)?.id ?? "")),
  );
  return {
    total: count?.n ?? 0,
    rows: rows.map((r) => ({
      id: r.id,
      stored: r.stored.toISOString(),
      ...describeStatement(
        r.statement as Obj,
        r.name ? `${r.name}${r.email ? ` (${r.email})` : ""}` : null,
        r.connection ? `Connection: ${r.connection}` : r.sessionId ? "A course on this site" : "This site",
        names,
      ),
      statement: r.statement as Obj,
    })),
  };
}

/** How each question was answered: from "answered" statements, grouped by question. */
export async function questionResults(db: Database, f: RecordFilters) {
  const where = and(await conditions({ ...f, verb: "" }), eq(xapiStatements.verbId, VERBS.answered));
  // Each statement's result is stored encrypted (decision 0059), so answers are counted here once opened.
  const found = await db
    .select({
      question: xapiStatements.objectId,
      text: sql<string | null>`${xapiStatements.statement}->'object'->'definition'->'name'->>'en-GB'`,
      actor: xapiStatements.actorKey,
      result: sql<unknown>`${xapiStatements.statement}->'result'`,
    })
    .from(xapiStatements)
    .leftJoin(user, eq(user.id, xapiStatements.userId))
    .where(where);
  const by = new Map<
    string,
    { question: string; text: string; answers: number; actors: Set<string>; right: number }
  >();
  for (const s of found) {
    const r = by.get(s.question) ?? {
      question: s.question,
      text: "",
      answers: 0,
      actors: new Set(),
      right: 0,
    };
    if (s.text && s.text > r.text) r.text = s.text;
    r.answers++;
    r.actors.add(s.actor);
    if (isObj(s.result) && s.result.success === true) r.right++;
    by.set(s.question, r);
  }
  const rows = [...by.values()]
    .map(({ actors, ...r }) => ({ ...r, people: actors.size }))
    .sort((a, b) => a.right / Math.max(a.answers, 1) - b.right / Math.max(b.answers, 1))
    .slice(0, 200);
  return rows.map((r) => ({
    ...r,
    text: r.text || r.question,
    percentRight: r.answers ? Math.round((100 * r.right) / r.answers) : 0,
  }));
}

// ---- Connections ----

export async function listConnections(db: Database) {
  return db
    .select({
      id: xapiConnections.id,
      name: xapiConnections.name,
      key: xapiConnections.key,
      canWrite: xapiConnections.canWrite,
      canRead: xapiConnections.canRead,
      createdAt: xapiConnections.createdAt,
      lastUsedAt: xapiConnections.lastUsedAt,
      revokedAt: xapiConnections.revokedAt,
      expiresAt: xapiConnections.expiresAt,
    })
    .from(xapiConnections)
    .orderBy(desc(xapiConnections.createdAt));
}

/** Makes a connection; the secret is shown this once and only its hash is kept. */
export async function createConnection(
  db: Database,
  actor: Actor,
  input: { name: string; canWrite: boolean; canRead: boolean; expires: string },
  now = new Date(),
): Promise<{ ok: true; key: string; secret: string } | { ok: false; message: string }> {
  const name = input.name.trim().slice(0, 100);
  if (!name) return { ok: false, message: "Give the connection a name, such as the tool it's for." };
  // Every secret stops working on a day chosen here, at most two years ahead (docs/security/key-management.md).
  const ends = keyEndProblem(input.expires, now);
  if (ends) return { ok: false, message: ends };
  if (!input.canWrite && !input.canRead)
    return {
      ok: false,
      message: "Choose what the tool may do: send records here, read them, or both.",
    };
  const key = `k_${randomSecret(12)}`;
  const secret = randomSecret(24);
  await db.insert(xapiConnections).values({
    name,
    key,
    secretHash: await sha256(secret),
    canWrite: input.canWrite,
    canRead: input.canRead,
    createdBy: actor.id,
    expiresAt: endOfDayInLondon(input.expires),
  });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "xapi.connection-created",
    target: name,
    details: { key, canWrite: input.canWrite, canRead: input.canRead },
  });
  return { ok: true, key, secret };
}

export async function revokeConnection(db: Database, actor: Actor, id: string) {
  const [c] = await db
    .update(xapiConnections)
    .set({ revokedAt: new Date() })
    .where(and(eq(xapiConnections.id, id), isNull(xapiConnections.revokedAt)))
    .returning({ name: xapiConnections.name, key: xapiConnections.key });
  if (!c) return { ok: false, message: "That connection has already ended." };
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "xapi.connection-revoked",
    target: c.name,
    details: { key: c.key },
  });
  return { ok: true, message: `${c.name} can no longer use the record store.` };
}

// ---- Forwarding ----

export async function getForwarding(db: Database) {
  const [f] = await db.select().from(xapiForwarding).where(eq(xapiForwarding.id, 1)).limit(1);
  return f
    ? {
        on: f.on,
        endpoint: f.endpoint,
        key: f.key,
        lastOkAt: f.lastOkAt,
        lastError: f.lastError,
        lastErrorAt: f.lastErrorAt,
      }
    : null;
}

/** Saves forwarding. A blank secret keeps the one already saved; it is encrypted and never shown again. */
export async function saveForwarding(
  db: Database,
  actor: Actor,
  siteSecret: string,
  input: { on: boolean; endpoint: string; key: string; secret: string },
  baseURL: string,
): Promise<{ ok: boolean; message: string; field?: "endpoint" | "key" | "secret" }> {
  const endpoint = input.endpoint.trim();
  const current = await getForwarding(db);
  if (input.on || endpoint) {
    if (!endpoint)
      return {
        ok: false,
        field: "endpoint",
        message: "Enter the other record store's address, starting https://.",
      };
    if (!/^https:\/\/[^\s]+$/i.test(endpoint))
      return {
        ok: false,
        field: "endpoint",
        message: "The other record store's address must start with https://, with no spaces.",
      };
    // Never an address in a private or internal network (ASVS 5.2.6); it is checked again on every send.
    const problem = typedAddressProblem(endpoint, baseURL);
    if (problem) return { ok: false, field: "endpoint", message: problem };
    if (!input.key.trim())
      return { ok: false, field: "key", message: "Enter the key the other record store gave you." };
    if (!input.secret && !current)
      return { ok: false, field: "secret", message: "Enter the secret the other record store gave you." };
  }
  const values = {
    on: input.on,
    endpoint: endpoint.slice(0, 500),
    key: input.key.trim().slice(0, 300),
    updatedBy: actor.id,
    updatedAt: new Date(),
    ...(input.secret
      ? { secretEncrypted: await encryptText(siteSecret, input.secret, "xapi-forwarding") }
      : {}),
  };
  if (current) await db.update(xapiForwarding).set(values).where(eq(xapiForwarding.id, 1));
  else
    await db.insert(xapiForwarding).values({
      id: 1,
      secretEncrypted: await encryptText(siteSecret, input.secret, "xapi-forwarding"),
      ...values,
    });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "xapi.forwarding-changed",
    target: endpoint || "off",
    details: { on: input.on, secretChanged: Boolean(input.secret) },
  });
  return {
    ok: true,
    message: input.on
      ? "Forwarding is on: a copy of each new learning record goes to the other record store."
      : "Forwarding is off: learning records are kept on this site only.",
  };
}

/**
 * Secrets made before every secret had an end date are given one, two years after they were made, so none works
 * for ever. Run by the hourly jobs; once every secret has one, it changes nothing.
 */
export async function dateConnectionSecrets(db: Database) {
  const dated = await db
    .update(xapiConnections)
    .set({ expiresAt: sql`${xapiConnections.createdAt} + make_interval(days => ${KEY_MAX_DAYS})` })
    .where(isNull(xapiConnections.expiresAt))
    .returning({ id: xapiConnections.id });
  return dated.length;
}
