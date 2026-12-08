import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { loadSettings } from "~/config/store.server";
import { auditEvents, courses, emailSends, enrolments, user } from "~/db/schema";
import { requireIntegrations } from "~/integrations/guard.server";
import { announceNewPerson, emailSignInLink, findOrCreateLearner } from "~/server/accounts.server";
import type { Database } from "~/server/db";
import { addressHash, longDate } from "~/server/email-queue.server";
import { enrolmentFor, enrolPeople, publishedCourse } from "~/server/learning.server";
import { logError } from "~/server/log";
import { refHashesOf, refHashOf, reindexPeople, sealedPerson } from "~/server/people-store.server";
import { jsonAnswer, problem } from "~/server/problem";
import { clientAddress, limitKey, withinLimit } from "~/server/rate-limit.server";
import { textWithin } from "~/server/request-body";
import type { AppServices } from "~/server/services";
import {
  type ConnectionPermission,
  type EnrolmentRequest,
  enrolmentRequest,
  FAILURE_RATE,
  fieldErrors,
  isIdempotencyKey,
  KEY_RATE,
  MAX_BODY_BYTES,
  parseKey,
} from "./model";
import {
  decodeCursor,
  LIST_PARAMETERS,
  type ParameterError,
  PERSON_ID,
  PERSON_PARAMETERS,
  parseResultsQuery,
  queryFingerprint,
} from "./results";
import { checkCertificate, personVisible, readResults } from "./results.server";
import {
  integrationCalls,
  integrationConnections,
  integrationEnrolments,
  integrationIdempotency,
  integrationPeople,
} from "./schema";
import { sha256Hex } from "./store.server";
import { issueToken, keyFingerprint, readToken } from "./tokens.server";

/**
 * The site's API for other systems, version 1 (decisions 43, 46 and 58; described in docs/api/openapi.yaml). REST
 * and JSON under /api/v1/; a connection's key is exchanged at POST /api/v1/token for an access token that lasts 15
 * minutes (OAuth 2.0 client credentials), and only that token, sent as a Bearer token, opens the other addresses.
 * Problem details (RFC 9457) for every error, ISO 8601 times, Idempotency-Key on anything that creates, results a
 * page at a time with an opaque cursor, and 429 with Retry-After when a limit is reached. Absent while the hosting's
 * Integrations switch is off.
 */

export type ApiServices = Pick<
  AppServices,
  "db" | "auth" | "baseURL" | "siteName" | "integrations" | "secret"
>;

type Connection = typeof integrationConnections.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PREFIX = "/api/v1";

type Route = {
  name: "token" | "courses" | "enrolments" | "enrolment" | "results" | "personResults" | "certificate";
  allow: string;
  id?: string;
};

function match(path: string): Route | null {
  const p = path.replace(/\/+$/, "");
  if (p === "/token") return { name: "token", allow: "POST" };
  if (p === "/courses") return { name: "courses", allow: "GET" };
  if (p === "/enrolments") return { name: "enrolments", allow: "POST" };
  const m = /^\/enrolments\/([^/]+)$/.exec(p);
  if (m) return { name: "enrolment", allow: "GET", id: m[1] };
  if (p === "/results") return { name: "results", allow: "GET" };
  const person = /^\/people\/([^/]+)\/results$/.exec(p);
  if (person) return { name: "personResults", allow: "GET", id: person[1] };
  const cert = /^\/certificates\/([^/]+)$/.exec(p);
  if (cert) return { name: "certificate", allow: "GET", id: cert[1] };
  return null;
}

const NEEDS: Record<Exclude<Route["name"], "token">, ConnectionPermission> = {
  courses: "enrol",
  enrolments: "enrol",
  enrolment: "enrol",
  results: "results.read",
  personResults: "results.read",
  certificate: "results.read",
};

/**
 * The address as the call log keeps it. A certificate's number and a person's id are what the request carried, so
 * the log keeps the address's form instead.
 */
export function loggedPath(pathname: string) {
  return pathname
    .replace(/^(\/api\/v1\/certificates\/)[^/]+\/?$/, "$1{number}")
    .replace(/^(\/api\/v1\/people\/)[^/]+(\/results\/?)$/, "$1{personId}$2")
    .slice(0, 200);
}

/**
 * Problem types: tag URIs (RFC 4151), which name a kind of problem without pretending to be a web page. Each is
 * listed, with what to do about it, in docs/api/openapi.yaml.
 */
export const problemType = (name: string) => `tag:kanati.ai,2026:problems/${name}`;
const TYPE = problemType;

const unauthorised = (detail: string, invalid: boolean) =>
  problem(401, "Access token not accepted", {
    type: TYPE("token-not-accepted"),
    detail,
    headers: {
      "WWW-Authenticate": invalid ? 'Bearer realm="api", error="invalid_token"' : 'Bearer realm="api"',
    },
  });

/** Constant-time comparison of two hex digests of equal length. */
function sameDigest(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function logCall(
  db: Database,
  connectionId: string,
  request: Request,
  status: number,
  outcome: string,
) {
  const url = new URL(request.url);
  await db
    .insert(integrationCalls)
    .values({
      connectionId,
      method: request.method.toUpperCase().slice(0, 10),
      path: loggedPath(url.pathname),
      status,
      outcome: outcome.slice(0, 200),
    })
    .catch((error) => logError("connection.call-log", error));
}

/** Refused keys counted against the caller's network, read without counting. */
async function failuresOver(db: Database, key: string) {
  const r = await db.execute<{ count: number }>(sql`
    select count from request_limits
    where key = ${key} and window_start >= now() - make_interval(secs => ${FAILURE_RATE.windowSeconds})`);
  return Number(r.rows[0]?.count ?? 0) >= FAILURE_RATE.max;
}

type Authorised = { ok: true; connection: Connection } | { ok: false; response: Response };

/** Refusals from one network are counted, and past FAILURE_RATE it is told to wait (keys and tokens alike). */
async function failureLimit(db: Database, request: Request) {
  const failKey = await limitKey("api-key-fail", clientAddress(request));
  return {
    over: () => failuresOver(db, failKey),
    count: () => withinLimit(db, failKey, FAILURE_RATE.max, FAILURE_RATE.windowSeconds),
    tooMany: () =>
      problem(429, "Too many refused keys", {
        type: TYPE("rate-limited"),
        detail:
          "Too many requests with a key or token that was not accepted came from this network. Wait and try again.",
        headers: { "Retry-After": String(FAILURE_RATE.windowSeconds) },
      }),
  };
}

/** The connection a key belongs to, if the key is the one it has now; null for anything else. */
async function connectionForKey(db: Database, value: string) {
  const parsed = parseKey(value);
  if (!parsed) return { connection: null, known: null };
  const [c] = await db
    .select()
    .from(integrationConnections)
    .where(eq(integrationConnections.keyPrefix, parsed.prefix))
    .limit(1);
  const hash = await sha256Hex(parsed.key);
  return c && sameDigest(hash, c.keyHash)
    ? { connection: c, known: c }
    : { connection: null, known: c ?? null };
}

/** Why a connection can no longer be used, for its log; null while it can. */
function unusable(c: Connection): string | null {
  if (c.revokedAt) return "Key revoked";
  if (c.expiresAt && c.expiresAt.getTime() <= Date.now()) return "Key expired";
  return null;
}

async function authorise(
  services: ApiServices,
  request: Request,
  needs: ConnectionPermission,
): Promise<Authorised> {
  const { db } = services;
  const limit = await failureLimit(db, request);
  if (await limit.over()) return { ok: false, response: limit.tooMany() };
  const refuse = async (response: Response, connectionId?: string, outcome?: string) => {
    await limit.count();
    if (connectionId && outcome) await logCall(db, connectionId, request, 401, outcome);
    return { ok: false as const, response };
  };
  const header = request.headers.get("authorization") ?? "";
  const m = /^Bearer[ ]+(\S+)$/i.exec(header.trim());
  const exchange =
    "Exchange the connection's key for an access token at POST /api/v1/token, then send the token as Authorization: Bearer <token>.";
  if (!m?.[1]) return refuse(unauthorised(exchange, false));
  const generic = "The access token is not valid, has expired or has been revoked.";
  // A key sent in place of a token is refused (ASVS 3.5.2), and its connection's log says so.
  if (parseKey(m[1])) {
    const { connection } = await connectionForKey(db, m[1]);
    return refuse(
      unauthorised(`A key is not an access token. ${exchange}`, true),
      connection?.id,
      "Key sent instead of an access token",
    );
  }
  const read = await readToken(services.secret, m[1]);
  if (!read.ok) {
    // An expired token's signature was good, so the connection it names is known and its log says why.
    const named = read.why === "expired" && UUID.test(read.claims.sub) ? read.claims.sub : undefined;
    return refuse(
      unauthorised(read.why === "expired" ? `${generic} ${exchange}` : generic, true),
      named,
      "Access token expired",
    );
  }
  const id = read.claims.sub;
  const [c] = UUID.test(id)
    ? await db.select().from(integrationConnections).where(eq(integrationConnections.id, id)).limit(1)
    : [];
  if (!c) return refuse(unauthorised(generic, true));
  const why = unusable(c);
  if (why) return refuse(unauthorised(generic, true), c.id, why);
  if (keyFingerprint(c.keyHash) !== read.claims.kf)
    return refuse(unauthorised(generic, true), c.id, "Key replaced since the token was made");
  if (!c.permissions.includes(needs)) {
    await logCall(db, c.id, request, 403, "Not allowed for this connection");
    return {
      ok: false,
      response: problem(403, "Not allowed for this key", {
        type: TYPE("not-allowed"),
        detail: "This connection is not allowed to do this. An administrator can change what it may do.",
        headers: { "WWW-Authenticate": 'Bearer realm="api", error="insufficient_scope"' },
      }),
    };
  }
  if (!(await withinLimit(db, `api-key:${c.id}`, KEY_RATE.max, KEY_RATE.windowSeconds))) {
    await logCall(db, c.id, request, 429, "Rate limit reached");
    return {
      ok: false,
      response: problem(429, "Too many requests", {
        type: TYPE("rate-limited"),
        detail: `Each key may make ${KEY_RATE.max} requests a minute.`,
        headers: { "Retry-After": String(KEY_RATE.windowSeconds) },
      }),
    };
  }
  await db
    .update(integrationConnections)
    .set({ lastUsedAt: new Date() })
    .where(eq(integrationConnections.id, c.id));
  return { ok: true, connection: c };
}

/** An error as OAuth 2.0 words it (RFC 6749 section 5.2), never kept by a cache. */
function oauthError(status: number, error: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      ...headers,
    },
  });
}

/** The client id and key a token request carries: in an HTTP Basic header, or in the form (RFC 6749 2.3.1). */
function clientCredentials(request: Request, form: URLSearchParams) {
  const header = (request.headers.get("authorization") ?? "").trim();
  const basic = /^Basic[ ]+([A-Za-z0-9+/=]{1,1000})$/i.exec(header);
  if (basic?.[1]) {
    let decoded = "";
    try {
      decoded = atob(basic[1]);
    } catch {
      return { header: true, id: "", key: "", twice: false };
    }
    const at = decoded.indexOf(":");
    const part = (s: string) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, " "));
      } catch {
        return "";
      }
    };
    return {
      header: true,
      id: part(at === -1 ? decoded : decoded.slice(0, at)),
      key: at === -1 ? "" : part(decoded.slice(at + 1)),
      twice: form.has("client_secret"),
    };
  }
  return {
    header: header !== "",
    id: form.get("client_id") ?? "",
    key: form.get("client_secret") ?? "",
    twice: false,
  };
}

/**
 * POST /api/v1/token: the OAuth 2.0 client credentials grant (RFC 6749 section 4.4). The client id is the key's
 * visible prefix and the client secret the whole key. A key that is wrong, revoked or expired gets invalid_client
 * and counts towards the network's limit of refusals, as at every other address.
 */
async function tokenAnswer(services: ApiServices, request: Request): Promise<Response> {
  const { db } = services;
  const limit = await failureLimit(db, request);
  if (await limit.over()) return limit.tooMany();
  const type = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  const text = type === "application/x-www-form-urlencoded" ? await textWithin(request, 4096) : undefined;
  if (text === undefined) return oauthError(400, "invalid_request");
  const form = new URLSearchParams(text);
  const sent = clientCredentials(request, form);
  if (sent.twice) return oauthError(400, "invalid_request");
  const challenge = { "WWW-Authenticate": 'Basic realm="api"' };
  const { connection, known } = sent.key
    ? await connectionForKey(db, sent.key)
    : { connection: null, known: null };
  const wrongId = connection && sent.id !== "" && sent.id !== connection.keyPrefix;
  if (!connection || wrongId) {
    await limit.count();
    if (known) await logCall(db, known.id, request, 401, "Wrong key");
    return oauthError(401, "invalid_client", challenge);
  }
  const why = unusable(connection);
  if (why) {
    await limit.count();
    await logCall(db, connection.id, request, 401, why);
    return oauthError(401, "invalid_client", challenge);
  }
  const grant = form.get("grant_type");
  if (!grant) return oauthError(400, "invalid_request");
  if (grant !== "client_credentials") {
    await logCall(db, connection.id, request, 400, "Token asked for with another grant");
    return oauthError(400, "unsupported_grant_type");
  }
  if (!(await withinLimit(db, `api-key:${connection.id}`, KEY_RATE.max, KEY_RATE.windowSeconds))) {
    await logCall(db, connection.id, request, 429, "Rate limit reached");
    return problem(429, "Too many requests", {
      type: TYPE("rate-limited"),
      detail: `Each key may make ${KEY_RATE.max} requests a minute.`,
      headers: { "Retry-After": String(KEY_RATE.windowSeconds) },
    });
  }
  const issued = await issueToken(services.secret, connection);
  await db
    .update(integrationConnections)
    .set({ lastUsedAt: new Date() })
    .where(eq(integrationConnections.id, connection.id));
  await logCall(db, connection.id, request, 200, "Access token issued");
  return new Response(
    JSON.stringify({ access_token: issued.token, token_type: "Bearer", expires_in: issued.expiresIn }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        Pragma: "no-cache",
      },
    },
  );
}

/** Courses a connection may enrol people on: published, not archived, and among its chosen ones if it has any. */
async function enrollableCourses(db: Database, c: Connection) {
  const conds = [
    eq(courses.isTemplate, false),
    isNull(courses.archivedAt),
    sql`${courses.publishedVersion} is not null`,
  ];
  if (c.courseIds) {
    if (c.courseIds.length === 0) return [];
    conds.push(inArray(courses.id, c.courseIds));
  }
  return db
    .select({ id: courses.id, title: courses.title, updatedAt: courses.updatedAt })
    .from(courses)
    .where(and(...conds))
    .orderBy(asc(sql`lower(${courses.title})`));
}

type EnrolmentBody = {
  id: string;
  courseId: string;
  courseTitle: string;
  person: { email: string; name: string; externalRef: string | null };
  state: "enrolled" | "ended";
  enrolledAt: string;
  dueAt: string | null;
  accessEndsAt: string | null;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The enrolment as the API shows it. No progress or results: those are GET /results, with Read results. */
async function enrolmentBody(
  db: Database,
  connectionId: string,
  enrolmentId: string,
): Promise<EnrolmentBody | null> {
  const [r] = await db
    .select({
      id: enrolments.id,
      courseId: enrolments.courseId,
      title: courses.title,
      status: enrolments.status,
      enrolledAt: enrolments.enrolledAt,
      dueAt: enrolments.dueAt,
      accessEndsAt: enrolments.accessEndsAt,
      email: user.email,
      name: user.name,
      externalRef: integrationPeople.externalRef,
    })
    .from(integrationEnrolments)
    .innerJoin(enrolments, eq(enrolments.id, integrationEnrolments.enrolmentId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .leftJoin(
      integrationPeople,
      and(eq(integrationPeople.connectionId, connectionId), eq(integrationPeople.userId, enrolments.userId)),
    )
    .where(
      and(
        eq(integrationEnrolments.connectionId, connectionId),
        eq(integrationEnrolments.enrolmentId, enrolmentId),
      ),
    )
    .limit(1);
  if (!r) return null;
  return {
    id: r.id,
    courseId: r.courseId,
    courseTitle: r.title,
    person: { email: r.email, name: r.name, externalRef: r.externalRef ?? null },
    state: r.status === "active" || r.status === "completed" ? "enrolled" : "ended",
    enrolledAt: r.enrolledAt.toISOString(),
    dueAt: iso(r.dueAt),
    accessEndsAt: iso(r.accessEndsAt),
  };
}

const NO_COURSE = "No published course with this id that this connection may enrol people on.";

type Outcome =
  | { status: 200 | 201; body: EnrolmentBody; location: string; log: string; userId: string }
  | { status: number; problem: Response; log: string };

/**
 * Enrols one person for a connection. Finds them by email or makes a learner account; enrols them on the course's
 * published version; emails them a sign-in link when the enrolment is new, unless they already had an account and
 * the request said not to. A repeat of an enrolment that exists answers 200 and sends nothing.
 */
export async function enrolForConnection(
  services: ApiServices,
  c: Connection,
  input: EnrolmentRequest,
): Promise<Outcome> {
  const { db } = services;
  const email = input.email.toLowerCase();
  const allowed = !c.courseIds || c.courseIds.includes(input.courseId);
  const pub = allowed && UUID.test(input.courseId) ? await publishedCourse(db, input.courseId) : null;
  if (!pub || pub.row.archivedAt)
    return {
      status: 422,
      log: "Course not available",
      problem: problem(422, "The request is not valid", {
        type: TYPE("invalid-request"),
        extra: { errors: [{ pointer: "#/courseId", detail: NO_COURSE }] },
      }),
    };
  // One reference names one person for a connection: check before any account is made.
  if (input.externalRef) {
    const [owner] = await db
      .select({ userId: integrationPeople.userId, email: user.email })
      .from(integrationPeople)
      .innerJoin(user, eq(user.id, integrationPeople.userId))
      .where(
        and(
          eq(integrationPeople.connectionId, c.id),
          or(
            inArray(integrationPeople.refHash, await refHashesOf(input.externalRef)),
            sql`(${integrationPeople.refHash} is null and ${integrationPeople.externalRef} = ${input.externalRef})`,
          ),
        ),
      )
      .limit(1);
    if (owner && owner.email.toLowerCase() !== email)
      return {
        status: 409,
        log: "Reference belongs to someone else",
        problem: problem(409, "This reference belongs to someone else", {
          type: TYPE("reference-in-use"),
          detail: "This connection already uses this externalRef for a different email address.",
        }),
      };
  }
  const person = await findOrCreateLearner(db, {
    email,
    reason: `an enrolment from the connection ${c.name}`,
    details: { connectionId: c.id },
  });
  if (person.created) {
    await db
      .update(user)
      .set({ ...(await sealedPerson({ name: input.name })), updatedAt: new Date() })
      .where(eq(user.id, person.userId));
    await reindexPeople(db, [person.userId]);
    await announceNewPerson(db, person.userId);
  }
  const r = await enrolPeople(db, { id: null, kind: "system" }, input.courseId, [email]);
  const e = await enrolmentFor(db, person.userId, input.courseId);
  if (!r.ok || !e) throw new Error(`Enrolment not made: ${r.message}`);
  const already = r.ok && r.already > 0;
  await db
    .insert(integrationEnrolments)
    .values({ connectionId: c.id, enrolmentId: e.id })
    .onConflictDoNothing();
  if (input.externalRef)
    await db
      .insert(integrationPeople)
      .values({
        connectionId: c.id,
        userId: person.userId,
        externalRef: input.externalRef,
        refHash: await refHashOf(input.externalRef),
      })
      .onConflictDoUpdate({
        target: [integrationPeople.connectionId, integrationPeople.userId],
        set: {
          externalRef: input.externalRef,
          refHash: await refHashOf(input.externalRef),
          updatedAt: new Date(),
        },
      });
  let emailed = false;
  if (!already && !person.banned) {
    if (person.created || input.sendWelcome !== false) emailed = await welcome(services, person, pub.row, e);
    else await markNoEmail(db, person, e.id);
  }
  await db.insert(auditEvents).values({
    actorId: null,
    actorKind: "system",
    action: already ? "integrations.enrolment-confirmed" : "integrations.enrolment-made",
    target: pub.row.title,
    details: {
      connectionId: c.id,
      connection: c.name,
      enrolmentId: e.id,
      email,
      accountMade: person.created,
      emailed,
    },
  });
  const body = await enrolmentBody(db, c.id, e.id);
  if (!body) throw new Error("Enrolment not found after it was made.");
  return {
    status: already ? 200 : 201,
    body,
    location: `${PREFIX}/enrolments/${e.id}`,
    log: already ? "Already enrolled" : person.created ? "Enrolled; account made" : "Enrolled",
    userId: person.userId,
  };
}

/**
 * The sign-in link, in the site's own "New course for you" email when that email is on (one email does both jobs),
 * else in the plain sign-in email. The email log row is tied to the enrolment, so the site's scheduled "New course
 * for you" email is not sent a second time.
 */
async function welcome(
  services: ApiServices,
  person: { userId: string; email: string },
  course: { id: string; title: string },
  e: { id: string; dueAt: Date | null },
) {
  const settings = await loadSettings(services.db, services.siteName);
  const n = settings.notifications.enrolled;
  const [u] = await services.db
    .select({ name: user.name })
    .from(user)
    .where(eq(user.id, person.userId))
    .limit(1);
  const name = u?.name ?? person.email;
  const next = `/learn/${course.id}`;
  const ok = await emailSignInLink(services, {
    email: person.email,
    next,
    ...(n.on
      ? {
          message: {
            kind: "enrolled" as const,
            template: { subject: n.subject, body: n.body },
            values: {
              course: course.title,
              dueDate: longDate(e.dueAt) || "none",
              name,
              firstName: name.trim().split(/\s+/)[0] ?? name,
              contact: settings.site.supportEmail || `the people who run ${settings.site.name}`,
              signInLink: `${services.baseURL.replace(/\/$/, "")}/`,
            },
            linkField: "courseLink",
            reason: `You got this email because you were enrolled on a course on ${settings.site.name}.`,
          },
        }
      : {}),
  });
  if (ok && n.on)
    await services.db
      .execute(sql`
        update email_sends set ref = ${e.id} where id = (
          select id from email_sends where kind = 'enrolled' and user_id = ${person.userId} and ref is null
          order by created_at desc limit 1)`)
      .catch(() => {});
  return ok;
}

/** The connection asked for no email: logged as not sent, so the scheduled "New course for you" is not sent either. */
async function markNoEmail(db: Database, person: { userId: string; email: string }, enrolmentId: string) {
  await db
    .insert(emailSends)
    .values({
      batchId: crypto.randomUUID(),
      kind: "enrolled",
      userId: person.userId,
      toEmail: person.email,
      toHash: await addressHash(person.email),
      ref: enrolmentId,
      status: "skipped",
      lastError: "The system that enrolled them asked for no email.",
    })
    .onConflictDoNothing();
}

const badRequest = (detail: string) =>
  problem(400, "The request could not be read", { type: TYPE("unreadable-request"), detail });

/** An answer, what the call log says about it, and the person it names (kept with a remembered answer). */
type Answer = { status: number; response: Response; log?: string; userId?: string };

/** Runs a creating request once per Idempotency-Key: a repeat gets the first answer and changes nothing. */
async function onceOnly(
  db: Database,
  c: Connection,
  request: Request,
  bodyText: string,
  run: () => Promise<Answer>,
): Promise<Answer & { replayed?: boolean }> {
  const key = request.headers.get("idempotency-key");
  if (key === null) return run();
  if (!isIdempotencyKey(key))
    return {
      status: 400,
      response: badRequest("Idempotency-Key must be 1 to 255 visible ASCII characters."),
    };
  const hash = await sha256Hex(
    `${request.method.toUpperCase()} ${new URL(request.url).pathname}\n${bodyText}`,
  );
  const claimed = await db
    .insert(integrationIdempotency)
    .values({ connectionId: c.id, key, requestHash: hash })
    .onConflictDoNothing()
    .returning({ key: integrationIdempotency.key });
  if (claimed.length === 0) {
    const [first] = await db
      .select()
      .from(integrationIdempotency)
      .where(and(eq(integrationIdempotency.connectionId, c.id), eq(integrationIdempotency.key, key)))
      .limit(1);
    if (first && first.requestHash !== hash)
      return {
        status: 422,
        response: problem(422, "Idempotency-Key already used", {
          type: TYPE("idempotency-key-reused"),
          detail:
            "This Idempotency-Key was used for a different request. Use a new key for each new request.",
        }),
      };
    if (!first || first.status === null)
      return {
        status: 409,
        response: problem(409, "The first request with this Idempotency-Key is still being dealt with", {
          type: TYPE("idempotency-in-progress"),
          headers: { "Retry-After": "1" },
        }),
      };
    const headers: Record<string, string> = { "Idempotent-Replayed": "true" };
    if (first.location) headers.Location = first.location;
    const isProblem = first.status >= 400;
    return {
      status: first.status,
      replayed: true,
      response: new Response(first.body ?? "", {
        status: first.status,
        headers: {
          "Content-Type": isProblem
            ? "application/problem+json; charset=utf-8"
            : "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ...headers,
        },
      }),
    };
  }
  try {
    const out = await run();
    // Answers that depend on the moment (a limit, a fault) are not remembered, so trying again works.
    if (out.status === 429 || out.status >= 500)
      await db
        .delete(integrationIdempotency)
        .where(and(eq(integrationIdempotency.connectionId, c.id), eq(integrationIdempotency.key, key)));
    else
      await db
        .update(integrationIdempotency)
        .set({
          status: out.status,
          body: await out.response.clone().text(),
          location: out.response.headers.get("location"),
          userId: out.userId ?? null,
        })
        .where(and(eq(integrationIdempotency.connectionId, c.id), eq(integrationIdempotency.key, key)));
    return out;
  } catch (error) {
    await db
      .delete(integrationIdempotency)
      .where(and(eq(integrationIdempotency.connectionId, c.id), eq(integrationIdempotency.key, key)));
    throw error;
  }
}

/** Answers one request to /api/v1/<path>. */
export async function handleApi(services: ApiServices, request: Request, path: string): Promise<Response> {
  // Every address of the package answers "Page not found" while the switch is off (decision 42).
  requireIntegrations(services as AppServices);
  const { db } = services;
  const route = match(`/${path}`);
  if (!route)
    return problem(404, "Not found", {
      type: TYPE("not-found"),
      detail: "There is no such address in this API. See its description for the addresses it has.",
    });
  const method = request.method.toUpperCase();
  const allowed = route.allow.split(", ");
  if (!(allowed.includes(method) || (method === "HEAD" && allowed.includes("GET"))))
    return problem(405, "Method not allowed", {
      detail: `Use ${route.allow}.`,
      headers: { Allow: route.allow },
    });
  if (route.name === "token") return tokenAnswer(services, request);
  const auth = await authorise(services, request, NEEDS[route.name]);
  if (!auth.ok) return auth.response;
  const c = auth.connection;

  if (route.name === "courses") {
    const list = await enrollableCourses(db, c);
    await logCall(db, c.id, request, 200, `${list.length} courses listed`);
    return jsonAnswer(200, {
      data: list.map((x) => ({ id: x.id, title: x.title, updatedAt: x.updatedAt.toISOString() })),
    });
  }

  if (route.name === "enrolment") {
    const id = route.id ?? "";
    const body = UUID.test(id) ? await enrolmentBody(db, c.id, id) : null;
    if (!body) {
      await logCall(db, c.id, request, 404, "Enrolment not found");
      return problem(404, "Not found", {
        type: TYPE("not-found"),
        detail: "This connection has no enrolment with this id.",
      });
    }
    await logCall(db, c.id, request, 200, "Enrolment read");
    return jsonAnswer(200, body);
  }

  if (route.name === "results" || route.name === "personResults") return results(db, c, request, route);

  if (route.name === "certificate") {
    let number = "";
    try {
      number = decodeURIComponent(route.id ?? "").slice(0, 40);
    } catch {
      number = "";
    }
    const found = number ? await checkCertificate(db, c, number) : null;
    if (!found) {
      await logCall(db, c.id, request, 404, "Certificate not found");
      return problem(404, "Not found", {
        type: TYPE("not-found"),
        detail: "No certificate with this number on this connection's courses.",
      });
    }
    await logCall(db, c.id, request, 200, "Certificate checked");
    return jsonAnswer(200, found);
  }

  // POST /enrolments
  const type = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") {
    await logCall(db, c.id, request, 415, "Not JSON");
    return problem(415, "Send JSON", {
      type: TYPE("unsupported-media-type"),
      detail: "Send the body as application/json.",
      headers: { "Accept-Post": "application/json" },
    });
  }
  const text = await textWithin(request, MAX_BODY_BYTES);
  if (text === undefined) {
    await logCall(db, c.id, request, 413, "Body too large");
    return problem(413, "The request is too large", {
      type: TYPE("too-large"),
      detail: `The body may be at most ${MAX_BODY_BYTES / 1024} KB.`,
    });
  }
  const out = await onceOnly(db, c, request, text, async () => {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { status: 400, response: badRequest("The body is not valid JSON.") };
    }
    const parsed = enrolmentRequest.safeParse(json);
    if (!parsed.success)
      return {
        status: 422,
        response: problem(422, "The request is not valid", {
          type: TYPE("invalid-request"),
          extra: { errors: fieldErrors(parsed.error) },
        }),
      };
    const r = await enrolForConnection(services, c, parsed.data);
    if ("problem" in r) return { status: r.status, response: r.problem, log: r.log };
    return {
      status: r.status,
      response: jsonAnswer(r.status, r.body, { Location: r.location }),
      log: r.log,
      userId: r.userId,
    };
  });
  await logCall(
    db,
    c.id,
    request,
    out.status,
    out.replayed
      ? "Repeat answered from the first request"
      : (out.log ?? (out.status < 300 ? "Done" : "Refused")),
  );
  return out.response;
}

const invalidParameters = (errors: ParameterError[]) =>
  problem(400, "The request is not valid", {
    type: TYPE("invalid-parameters"),
    detail: "A query parameter is not valid. Each one that is wrong is listed.",
    extra: { errors },
  });

/** GET /results and GET /people/{personId}/results: one page of results, filtered, with a cursor to the next. */
async function results(db: Database, c: Connection, request: Request, route: Route): Promise<Response> {
  const forPerson = route.name === "personResults";
  const personId = forPerson ? (route.id ?? "") : null;
  if (personId !== null && !(PERSON_ID.test(personId) && (await personVisible(db, c, personId)))) {
    await logCall(db, c.id, request, 404, "Person not found");
    return problem(404, "Not found", {
      type: TYPE("not-found"),
      detail: "No person with this id is enrolled on this connection's courses.",
    });
  }
  const parsed = parseResultsQuery(
    new URL(request.url).searchParams,
    forPerson ? PERSON_PARAMETERS : LIST_PARAMETERS,
  );
  if (!parsed.ok) {
    await logCall(db, c.id, request, 400, "Parameters not valid");
    return invalidParameters(parsed.errors);
  }
  const { filters, limit, cursor } = parsed.query;
  if (personId !== null) filters.personId = personId;
  const fingerprint = await queryFingerprint(c.id, route.name, filters);
  const after = cursor ? decodeCursor(cursor) : null;
  if (after && after.query !== fingerprint) {
    await logCall(db, c.id, request, 400, "Cursor from another query");
    return invalidParameters([
      {
        parameter: "cursor",
        detail:
          "This cursor belongs to a different query. Repeat the query it came from, or start again without it.",
      },
    ]);
  }
  const page = await readResults(db, c, filters, { limit, after, fingerprint });
  await logCall(
    db,
    c.id,
    request,
    200,
    forPerson ? `${page.data.length} results read for one person` : `${page.data.length} results listed`,
  );
  return jsonAnswer(200, page);
}
