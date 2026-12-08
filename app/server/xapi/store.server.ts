import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or, type SQL, sql } from "drizzle-orm";
import {
  user,
  xapiConnections,
  xapiDocuments,
  xapiForwarding,
  xapiSessions,
  xapiStatements,
} from "~/db/schema";
import { decryptText, sealPersonalJson, siteSecret } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { sendChecked, typedAddressProblem } from "~/server/outgoing";
import { emailIs } from "~/server/people-store.server";
import { withinLimit } from "~/server/rate-limit.server";
import {
  type Agent,
  agentKey,
  isObj,
  type Json,
  type Obj,
  objectIdOf,
  prepareStatement,
  registrationOf,
  type Statement,
  sameStatement,
  UUID,
  VERBS,
  verbOf,
} from "./statements";

/**
 * The site's xAPI record store (decision 0016): who may use it, storing and finding statements, and documents.
 * Launch sessions (cmi5 and xAPI courses) and connections (other learning tools) authenticate with HTTP Basic.
 */

export type StoreServices = { db: Database; baseURL: string; secret: string; siteName: string };
export type SessionRow = typeof xapiSessions.$inferSelect;
export type ConnectionRow = typeof xapiConnections.$inferSelect;
export type Who =
  | { kind: "session"; session: SessionRow; canRead: true; canWrite: true }
  | { kind: "connection"; connection: ConnectionRow; canRead: boolean; canWrite: boolean }
  | { kind: "lms" };

export const XAPI_PATH = "/xapi/";
const MAX_LIMIT = 500;

/**
 * Limits that keep one course or tool from filling the store (security review M6, decision 0041). A statement or a
 * document larger than these is refused with 413; a launch that sends more than its share is refused with 429.
 */
export const LIMITS = {
  statementBytes: 100 * 1024,
  documentBytes: 1024 * 1024,
  /** Statements and document changes one launch may send in a minute. */
  launchPerMinute: 600,
  /** Statements and document changes one launch may send in all (a launch lasts at most 12 hours). */
  launchTotal: 20_000,
};
/** How long a launch's token keeps working after the course has ended its session, for its last saves. */
export const ENDED_GRACE_SECONDS = 60;
/** cmi5's launch data: written by the LMS, read by the course, never changed by it. */
export const LAUNCH_DATA = "LMS.LaunchData";

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomSecret(bytes = 24): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** The Basic credentials for a launch or connection: base64 of "id:secret". */
export const basicToken = (id: string, secret: string) => btoa(`${id}:${secret}`);

/** The person a request may act for, from its Authorization header. */
export type Requester = Exclude<Who, { kind: "lms" }>;

export async function authenticate(db: Database, header: string | null): Promise<Requester | null> {
  const m = /^Basic\s+(\S+)$/i.exec(header ?? "");
  if (!m) return null;
  let decoded: string;
  try {
    decoded = atob(m[1] as string);
  } catch {
    return null;
  }
  const i = decoded.indexOf(":");
  if (i < 1) return null;
  const id = decoded.slice(0, i);
  const secret = decoded.slice(i + 1);
  const hash = await sha256(secret);
  if (UUID.test(id)) {
    const [s] = await db.select().from(xapiSessions).where(eq(xapiSessions.id, id)).limit(1);
    if (!s || s.tokenHash !== hash || s.expiresAt < new Date() || s.abandonedAt) return null;
    // Once the course ends its session the token stops working, after a short grace for its last saves.
    if (s.terminatedAt && s.terminatedAt.getTime() < Date.now() - ENDED_GRACE_SECONDS * 1000) return null;
    return { kind: "session", session: s, canRead: true, canWrite: true };
  }
  const [c] = await db.select().from(xapiConnections).where(eq(xapiConnections.key, id)).limit(1);
  // A revoked secret, or one past the end of its last day, no longer works.
  if (!c || c.revokedAt || (c.expiresAt && c.expiresAt <= new Date()) || c.secretHash !== hash) return null;
  await db.update(xapiConnections).set({ lastUsedAt: new Date() }).where(eq(xapiConnections.id, c.id));
  return { kind: "connection", connection: c, canRead: c.canRead, canWrite: c.canWrite };
}

/** The agent the store names as the authority on what it stores. */
export function authorityFor(who: Who, baseURL: string): Agent {
  if (who.kind === "connection")
    return {
      objectType: "Agent",
      name: who.connection.name,
      account: { homePage: baseURL, name: `connection:${who.connection.key}` },
    };
  return {
    objectType: "Agent",
    name: "Learning management system",
    account: { homePage: baseURL, name: "lms" },
  };
}

/** The person on the site an agent is, when it is one: the site's own account, or an email address of a person. */
export async function personFor(db: Database, agent: unknown, baseURL: string): Promise<string | null> {
  if (!isObj(agent)) return null;
  if (isObj(agent.account) && agent.account.homePage === baseURL && typeof agent.account.name === "string") {
    const [u] = await db.select({ id: user.id }).from(user).where(eq(user.id, agent.account.name)).limit(1);
    return u?.id ?? null;
  }
  if (typeof agent.mbox === "string") {
    const email = agent.mbox.replace(/^mailto:/i, "").toLowerCase();
    const [u] = await db
      .select({ id: user.id })
      .from(user)
      .where(await emailIs(email))
      .limit(1);
    return u?.id ?? null;
  }
  return null;
}

export type StoreError = { status: number; message: string };

/**
 * Stores statements, all or none. `check` runs on each prepared statement before anything is stored (cmi5's rules);
 * statements already stored with the same id are left alone.
 */
export async function storeStatements(
  services: StoreServices,
  who: Who,
  input: unknown[],
  options: { putId?: string; version: string; check?: (s: Statement) => Promise<string | null> },
): Promise<{ ok: true; ids: string[]; stored: Statement[] } | ({ ok: false } & StoreError)> {
  const { db, baseURL } = services;
  if (input.length === 0) return { ok: true, ids: [], stored: [] };
  if (input.length > 1000)
    return { ok: false, status: 413, message: "Send at most 1,000 statements at once." };
  const now = new Date();
  const authority = authorityFor(who, baseURL);
  const prepared: Statement[] = [];
  for (const [i, raw] of input.entries())
    if (new TextEncoder().encode(JSON.stringify(raw)).length > LIMITS.statementBytes)
      return {
        ok: false,
        status: 413,
        message: `A statement can be at most ${LIMITS.statementBytes / 1024} KB; ${input.length > 1 ? `statement ${i + 1} in the batch` : "this one"} is larger.`,
      };
  for (const raw of input) {
    const r = prepareStatement(raw, { id: options.putId, stored: now, authority, version: options.version });
    if (!r.ok) return { ok: false, status: 400, message: r.reason };
    prepared.push(r.statement);
  }
  const ids = prepared.map((s) => s.id as string);
  if (new Set(ids).size !== ids.length)
    return { ok: false, status: 400, message: "Two statements in the batch share an id." };
  if (who.kind === "session") {
    const mine = agentKey(who.session.actor);
    for (const s of prepared) {
      if (agentKey(s.actor) !== mine)
        return {
          ok: false,
          status: 403,
          message: "A launch can only send statements about its own learner.",
        };
      // A statement may leave the registration out, but may not name another one (security review M6).
      const reg = registrationOf(s);
      if (reg !== null && reg !== who.session.registration)
        return {
          ok: false,
          status: 403,
          message:
            "A launch can only send statements for its own registration (the one it was launched with).",
        };
    }
  }
  const existing = await db.select().from(xapiStatements).where(inArray(xapiStatements.id, ids));
  const fresh: Statement[] = [];
  for (const s of prepared) {
    const old = existing.find((e) => e.id === s.id);
    if (old) {
      if (!sameStatement(old.statement as Obj, s))
        return {
          ok: false,
          status: 409,
          message: `A different statement with the id ${s.id} is already stored.`,
        };
      continue;
    }
    if (options.check) {
      const refused = await options.check(s);
      if (refused) return { ok: false, status: 400, message: refused };
    }
    fresh.push(s);
  }
  // Voiding: the target may not itself be a voiding statement, and a launch or a connection may void only what it
  // sent itself (a target not stored yet is accepted, as xAPI asks, and voids nothing). cmi5 says a course it
  // launches may not void at all (section 6.3 of the specification).
  const batch = new Set(fresh.map((s) => s.id as string));
  for (const s of fresh)
    if (verbOf(s) === VERBS.voided) {
      if (who.kind === "session" && who.session.kind === "cmi5")
        return { ok: false, status: 403, message: "A cmi5 course can't void statements." };
      const target = String((s.object as Obj).id).toLowerCase();
      const [t] = await db.select().from(xapiStatements).where(eq(xapiStatements.id, target)).limit(1);
      if (t && t.verbId === VERBS.voided)
        return { ok: false, status: 400, message: "A voiding statement can't be voided." };
      if (t && !batch.has(target) && !sentBy(who, t))
        return {
          ok: false,
          status: 403,
          message:
            who.kind === "session"
              ? "A launch can only void statements it sent itself."
              : "A connection can only void statements it sent itself.",
        };
    }
  const rows = [];
  for (const s of fresh) {
    const voiding = verbOf(s) === VERBS.voided;
    rows.push({
      id: s.id as string,
      stored: now,
      timestamp: new Date(s.timestamp as string),
      actorKey: agentKey(s.actor) ?? `group:${JSON.stringify(s.actor).slice(0, 200)}`,
      verbId: verbOf(s),
      objectId: voiding ? String((s.object as Obj).id) : objectIdOf(s),
      registration: registrationOf(s),
      // The statement's result (score, success, response) is stored encrypted inside it (decision 0059); the
      // database layer opens it again whenever the statement is read.
      statement:
        s.result === undefined ? s : { ...s, result: await sealPersonalJson(siteSecret(), s.result) },
      sessionId: who.kind === "session" ? who.session.id : null,
      connectionId: who.kind === "connection" ? who.connection.id : null,
      userId: await personFor(db, s.actor, baseURL),
      preview: who.kind === "session" ? who.session.attemptId === null : false,
    });
  }
  if (rows.length) {
    await db.insert(xapiStatements).values(rows).onConflictDoNothing();
    const voided = rows.filter((r) => r.verbId === VERBS.voided).map((r) => r.objectId);
    if (voided.length)
      await db.update(xapiStatements).set({ voided: true }).where(inArray(xapiStatements.id, voided));
    await forward(services, fresh);
  }
  return { ok: true, ids, stored: fresh };
}

/** Whether a stored statement was sent by this requester (the LMS may void anything). */
function sentBy(who: Who, row: { sessionId: string | null; connectionId: string | null }) {
  if (who.kind === "session") return row.sessionId === who.session.id;
  if (who.kind === "connection") return row.connectionId === who.connection.id;
  return true;
}

/**
 * The statements a launch's results may be worked out from: those sent by a launch of the same registration for
 * the same learner, or written by the LMS itself. Statements from connections, or from a launch of anything else,
 * never count (security review M6).
 */
export function countableFor(db: Database, s: Pick<SessionRow, "registration" | "userId" | "actor">): SQL {
  const sessions = db
    .select({ id: xapiSessions.id })
    .from(xapiSessions)
    .where(and(eq(xapiSessions.registration, s.registration), eq(xapiSessions.userId, s.userId)));
  return and(
    eq(xapiStatements.registration, s.registration),
    eq(xapiStatements.actorKey, agentKey(s.actor) ?? ""),
    eq(xapiStatements.voided, false),
    or(
      inArray(xapiStatements.sessionId, sessions),
      and(isNull(xapiStatements.sessionId), isNull(xapiStatements.connectionId)),
    ),
  ) as SQL;
}

/**
 * Counts what a launch sends (statements, or one for a document change) against its limits: null when within them,
 * or the 429 to answer with.
 */
export async function launchBudget(
  db: Database,
  session: Pick<SessionRow, "id">,
  amount: number,
): Promise<StoreError | null> {
  if (amount <= 0) return null;
  if (!(await withinLimit(db, `xapi-minute:${session.id}`, LIMITS.launchPerMinute, 60, amount)))
    return {
      status: 429,
      message: `A launch can send at most ${LIMITS.launchPerMinute} statements and document changes a minute; wait a minute and send again.`,
    };
  if (!(await withinLimit(db, `xapi-total:${session.id}`, LIMITS.launchTotal, 13 * 3600, amount)))
    return {
      status: 429,
      message: `A launch can send at most ${LIMITS.launchTotal.toLocaleString("en-GB")} statements and document changes in all; open the course again to carry on.`,
    };
  return null;
}

/** The xAPI statement query (GET statements), within what the requester may read. */
export async function findStatements(
  db: Database,
  who: Who,
  q: URLSearchParams,
  baseURL: string,
): Promise<{ ok: true; body: Json; one?: boolean } | ({ ok: false } & StoreError)> {
  const id = q.get("statementId");
  const voidedId = q.get("voidedStatementId");
  const others = [...q.keys()].filter(
    (k) => !["statementId", "voidedStatementId", "format", "attachments"].includes(k),
  );
  // A launch reads only its own learner's statements in its own registration.
  const restrict = who.kind === "session" ? agentKey(who.session.actor) : null;
  const restrictReg = who.kind === "session" ? who.session.registration : null;
  if (id || voidedId) {
    if (others.length)
      return {
        ok: false,
        status: 400,
        message: "statementId and voidedStatementId can't be combined with other filters.",
      };
    const wanted = (id ?? voidedId) as string;
    if (!UUID.test(wanted)) return { ok: false, status: 400, message: "That isn't a statement id." };
    const [row] = await db
      .select()
      .from(xapiStatements)
      .where(eq(xapiStatements.id, wanted.toLowerCase()))
      .limit(1);
    if (
      !row ||
      row.voided !== Boolean(voidedId) ||
      (restrict && row.actorKey !== restrict) ||
      (restrictReg && row.registration !== restrictReg)
    )
      return { ok: false, status: 404, message: "No such statement." };
    return { ok: true, body: format(row.statement as Statement, q.get("format")), one: true };
  }
  const conds = [eq(xapiStatements.voided, false)];
  if (restrict) conds.push(eq(xapiStatements.actorKey, restrict));
  if (restrictReg) conds.push(eq(xapiStatements.registration, restrictReg));
  const agentParam = q.get("agent");
  if (agentParam) {
    let agent: unknown;
    try {
      agent = JSON.parse(agentParam);
    } catch {
      return { ok: false, status: 400, message: "agent must be a JSON agent." };
    }
    const key = agentKey(agent);
    if (!key) return { ok: false, status: 400, message: "agent must have exactly one identifier." };
    conds.push(eq(xapiStatements.actorKey, key));
  }
  const verb = q.get("verb");
  if (verb) conds.push(eq(xapiStatements.verbId, verb));
  const activity = q.get("activity");
  if (activity) {
    if (q.get("related_activities") === "true")
      conds.push(
        sql`(${xapiStatements.objectId} = ${activity} or jsonb_path_exists(${xapiStatements.statement}, '$.context.contextActivities.*[*] ? (@.id == $id)', jsonb_build_object('id', ${activity}::text)))`,
      );
    else conds.push(eq(xapiStatements.objectId, activity));
  }
  const registration = q.get("registration");
  if (registration) {
    if (!UUID.test(registration)) return { ok: false, status: 400, message: "registration must be a UUID." };
    conds.push(eq(xapiStatements.registration, registration.toLowerCase()));
  }
  const since = q.get("since");
  const until = q.get("until");
  if (since) conds.push(gt(xapiStatements.stored, new Date(since)));
  if (until) conds.push(lte(xapiStatements.stored, new Date(until)));
  const limit = Math.min(MAX_LIMIT, Number(q.get("limit") ?? 0) || MAX_LIMIT);
  const page = Math.max(0, Number(q.get("page") ?? 0) || 0);
  const ascending = q.get("ascending") === "true";
  const rows = await db
    .select({ statement: xapiStatements.statement })
    .from(xapiStatements)
    .where(and(...conds))
    .orderBy(ascending ? asc(xapiStatements.stored) : desc(xapiStatements.stored), asc(xapiStatements.id))
    .limit(limit + 1)
    .offset(page * limit);
  const more = rows.length > limit;
  const next = new URLSearchParams(q);
  next.set("page", String(page + 1));
  return {
    ok: true,
    body: {
      statements: rows.slice(0, limit).map((r) => format(r.statement as Statement, q.get("format"))),
      more: more ? `${new URL(XAPI_PATH, baseURL).pathname}statements?${next.toString()}` : "",
    },
  };
}

function format(s: Statement, f: string | null): Json {
  if (f !== "ids") return s;
  const ids = (a: Json): Json => {
    if (!isObj(a)) return a;
    const keep: Obj = {};
    for (const k of ["objectType", "mbox", "mbox_sha1sum", "openid", "account"])
      if (a[k] !== undefined) keep[k] = a[k] as Json;
    if (Array.isArray(a.member)) keep.member = a.member.map(ids);
    return keep;
  };
  const out = structuredClone(s) as Obj;
  out.actor = ids(out.actor as Json);
  if (isObj(out.verb)) out.verb = { id: out.verb.id as Json };
  if (isObj(out.object) && (out.object.objectType ?? "Activity") === "Activity")
    out.object = { objectType: "Activity", id: out.object.id as Json };
  return out;
}

// ---- Documents: state, activity profiles and agent profiles ----

export type DocKind = "state" | "activity-profile" | "agent-profile";
export type DocKey = {
  kind: DocKind;
  activityId: string;
  agentKey: string;
  registration: string;
  docId: string;
};

/**
 * What a launch may do with documents (security review M6): state and agent profiles for its own learner only;
 * state in its own registration, or, when the request names no registration, for its own activity only; cmi5's
 * launch data read but never changed; activity profiles, which every learner of an activity shares, read but never
 * changed. Null when allowed, or the 403 to answer with. Connections are not limited here.
 */
export function documentRefusal(
  who: Who,
  d: { kind: DocKind; activityId: string; agentKey: string; registration: string; docId: string | null },
  writing: boolean,
): StoreError | null {
  if (who.kind !== "session") return null;
  const s = who.session;
  const no = (message: string) => ({ status: 403, message });
  if (d.kind === "activity-profile")
    return writing
      ? no(
          "A launch can read activity profiles, which every learner of the activity shares, but not change them.",
        )
      : null;
  if (d.agentKey !== agentKey(s.actor)) return no("A launch can only use documents for its own learner.");
  if (d.kind === "agent-profile") return null;
  if (d.registration) {
    if (d.registration !== s.registration)
      return no("A launch can only use documents for its own registration (the one it was launched with).");
  } else if (d.activityId !== s.activityId)
    return no("Without a registration, a launch can only use documents for its own activity.");
  if (writing && s.kind === "cmi5" && d.docId === LAUNCH_DATA)
    return no(
      "The launch data (LMS.LaunchData) is written by the LMS; a course can read it but not change it.",
    );
  return null;
}

const isTextType = (t: string) => /^(text\/|application\/(json|xml|javascript)|[^;]*\+json)/i.test(t);

export async function getDocument(db: Database, key: DocKey) {
  const [row] = await db
    .select()
    .from(xapiDocuments)
    .where(
      and(
        eq(xapiDocuments.kind, key.kind),
        eq(xapiDocuments.activityId, key.activityId),
        eq(xapiDocuments.agentKey, key.agentKey),
        eq(xapiDocuments.registration, key.registration),
        eq(xapiDocuments.docId, key.docId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function listDocuments(db: Database, key: Omit<DocKey, "docId">, since: string | null) {
  const conds = [
    eq(xapiDocuments.kind, key.kind),
    eq(xapiDocuments.activityId, key.activityId),
    eq(xapiDocuments.agentKey, key.agentKey),
    eq(xapiDocuments.registration, key.registration),
  ];
  if (since) conds.push(gt(xapiDocuments.updatedAt, new Date(since)));
  return (
    await db
      .select({ docId: xapiDocuments.docId })
      .from(xapiDocuments)
      .where(and(...conds))
  ).map((r) => r.docId);
}

export const docBody = (row: { body: string; base64: boolean }) =>
  row.base64 ? Uint8Array.from(atob(row.body), (c) => c.charCodeAt(0)) : row.body;

/**
 * Saves a document. PUT replaces; POST merges two JSON objects. If-Match and If-None-Match are honoured; for
 * profiles, a PUT over an existing document needs one of them (xAPI's concurrency rule).
 */
export async function saveDocument(
  db: Database,
  key: DocKey,
  input: {
    bytes: Uint8Array;
    contentType: string;
    merge: boolean;
    ifMatch: string | null;
    ifNoneMatch: string | null;
  },
): Promise<{ ok: true; etag: string } | ({ ok: false } & StoreError)> {
  const tooBig = {
    ok: false as const,
    status: 413,
    message: `A document can be at most ${LIMITS.documentBytes / 1024 / 1024} MB.`,
  };
  if (input.bytes.length > LIMITS.documentBytes) return tooBig;
  const existing = await getDocument(db, key);
  if (input.ifMatch && (!existing || (input.ifMatch !== "*" && input.ifMatch !== `"${existing.etag}"`)))
    return { ok: false, status: 412, message: "The document has changed since you last read it." };
  if (input.ifNoneMatch === "*" && existing)
    return { ok: false, status: 412, message: "The document already exists." };
  if (!input.merge && existing && key.kind !== "state" && !input.ifMatch && !input.ifNoneMatch)
    return {
      ok: false,
      status: 409,
      message: "Send If-Match or If-None-Match to replace an existing profile.",
    };
  const text = isTextType(input.contentType);
  let body = text ? new TextDecoder().decode(input.bytes) : btoa(String.fromCharCode(...input.bytes));
  let contentType = input.contentType || "application/octet-stream";
  if (input.merge) {
    let incoming: unknown;
    try {
      incoming = JSON.parse(new TextDecoder().decode(input.bytes));
    } catch {
      return { ok: false, status: 400, message: "Only JSON documents can be merged (POST)." };
    }
    if (!isObj(incoming))
      return { ok: false, status: 400, message: "Only JSON objects can be merged (POST)." };
    if (existing) {
      let current: unknown;
      try {
        current = existing.base64 ? null : JSON.parse(existing.body);
      } catch {
        current = null;
      }
      if (!isObj(current))
        return {
          ok: false,
          status: 400,
          message: "The stored document isn't a JSON object, so it can't be merged.",
        };
      incoming = { ...current, ...incoming };
    }
    body = JSON.stringify(incoming);
    contentType = "application/json";
    if (new TextEncoder().encode(body).length > LIMITS.documentBytes) return tooBig;
  }
  const etag = await sha256(body);
  await db
    .insert(xapiDocuments)
    .values({ ...key, contentType, body, base64: !text && !input.merge, etag, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [
        xapiDocuments.kind,
        xapiDocuments.activityId,
        xapiDocuments.agentKey,
        xapiDocuments.registration,
        xapiDocuments.docId,
      ],
      set: { contentType, body, base64: !text && !input.merge, etag, updatedAt: new Date() },
    });
  return { ok: true, etag };
}

/** Deletes one document, or all of them for the key; `keep` names one that a delete of them all leaves alone. */
export async function deleteDocuments(
  db: Database,
  key: Omit<DocKey, "docId"> & { docId: string | null },
  keep?: string,
) {
  const conds = [
    eq(xapiDocuments.kind, key.kind),
    eq(xapiDocuments.activityId, key.activityId),
    eq(xapiDocuments.agentKey, key.agentKey),
    eq(xapiDocuments.registration, key.registration),
  ];
  if (key.docId !== null) conds.push(eq(xapiDocuments.docId, key.docId));
  else if (keep) conds.push(ne(xapiDocuments.docId, keep));
  await db.delete(xapiDocuments).where(and(...conds));
}

/** The most recent definition the store has seen for an activity. */
export async function activityFor(db: Database, activityId: string): Promise<Json> {
  const [row] = await db
    .select({ statement: xapiStatements.statement })
    .from(xapiStatements)
    .where(
      and(eq(xapiStatements.objectId, activityId), sql`${xapiStatements.statement}->'object' ? 'definition'`),
    )
    .orderBy(desc(xapiStatements.stored))
    .limit(1);
  const def =
    row && isObj((row.statement as Obj).object)
      ? ((row.statement as Obj).object as Obj).definition
      : undefined;
  return { objectType: "Activity", id: activityId, ...(def ? { definition: def } : {}) };
}

// ---- Forwarding a copy to another record store ----

async function forward(services: StoreServices, statements: Statement[]) {
  if (statements.length === 0) return;
  const [f] = await services.db.select().from(xapiForwarding).where(eq(xapiForwarding.id, 1)).limit(1);
  if (!f?.on) return;
  try {
    const secret = await decryptText(services.secret, f.secretEncrypted, "xapi-forwarding");
    if (secret === null) throw new Error("The saved secret couldn't be read; enter it again.");
    // Only to a public address, checked as it is connected to, with no redirect followed (app/server/outgoing.ts).
    const problem = typedAddressProblem(f.endpoint, services.baseURL);
    if (problem) throw new Error(problem);
    const res = await sendChecked(
      {
        url: `${f.endpoint.replace(/\/?$/, "/")}statements`,
        headers: {
          "Content-Type": "application/json",
          "X-Experience-API-Version": "1.0.3",
          Authorization: `Basic ${basicToken(f.key, secret)}`,
        },
        body: JSON.stringify(statements.map(({ authority: _a, stored: _s, ...rest }) => rest)),
      },
      { baseURL: services.baseURL },
    );
    if (res.kind === "refused")
      throw new Error(
        "That address leads into a private or internal network, which the site never sends to.",
      );
    if (res.kind !== "answered") throw new Error("It couldn't be reached.");
    if (res.code >= 300 && res.code < 400)
      throw new Error("The other record store sent the site to another address. Use the address it ends at.");
    if ((res.code < 200 || res.code >= 300) && res.code !== 409)
      throw new Error(`The other record store answered ${res.code}.`);
    await services.db.update(xapiForwarding).set({ lastOkAt: new Date() }).where(eq(xapiForwarding.id, 1));
  } catch (e) {
    await services.db
      .update(xapiForwarding)
      .set({
        lastError: (e instanceof Error ? e.message : "It couldn't be reached.").slice(0, 300),
        lastErrorAt: new Date(),
      })
      .where(eq(xapiForwarding.id, 1));
  }
}

/** Open launch sessions for a registration that have not ended (for cmi5's abandoned rule). */
export async function openSessions(db: Database, registration: string) {
  return db
    .select()
    .from(xapiSessions)
    .where(
      and(
        eq(xapiSessions.registration, registration),
        isNull(xapiSessions.terminatedAt),
        isNull(xapiSessions.abandonedAt),
      ),
    );
}
