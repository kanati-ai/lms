import { eq } from "drizzle-orm";
import type { PackageInfo } from "~/config/scorm-package";
import { scormAttempts } from "~/db/schema";
import { learnerCourse, refreshCompletion } from "~/server/learning.server";
import { readWithin } from "~/server/request-body";
import { getPackage } from "~/server/scorm.server";
import { type AppServices, servicesContext } from "~/server/services";
import { recordStoreOrigins, withCors } from "~/server/xapi/cors";
import { afterStatements, fetchToken, sessionCheck } from "~/server/xapi/launch.server";
import { acceptedVersion, agentKey, isObj, UUID } from "~/server/xapi/statements";
import {
  activityFor,
  authenticate,
  type DocKind,
  deleteDocuments,
  docBody,
  documentRefusal,
  findStatements,
  getDocument,
  LAUNCH_DATA,
  launchBudget,
  listDocuments,
  type StoreServices,
  saveDocument,
  storeStatements,
  type Who,
} from "~/server/xapi/store.server";
import type { Route } from "./+types/xapi";

/** The site's xAPI record store (decision 0016, docs/features/xapi-and-cmi5.md). */

const MAX_BODY = 5 * 1024 * 1024;

function reply(status: number, body: unknown, version: string, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = {
    "X-Experience-API-Version": version,
    "Cache-Control": "no-store",
    ...extra,
  };
  if (body === null) return new Response(null, { status, headers });
  if (body instanceof Uint8Array || typeof body === "string")
    return new Response(body as BodyInit, { status, headers });
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
const fail = (status: number, message: string, version = "1.0.3", extra: Record<string, string> = {}) =>
  reply(status, { error: message }, version, extra);

async function handle(
  request: Request,
  services: StoreServices & { content?: { origin: string; secret: string } },
  path: string,
) {
  const url = new URL(request.url);
  const q = url.searchParams;
  const method = request.method.toUpperCase();

  // cmi5's fetch address: no version header or Basic credentials; the address itself is the secret.
  if (path.startsWith("cmi5/fetch/")) {
    if (method !== "POST") return fail(405, "Use POST to fetch the token.");
    return Response.json(await fetchToken(services.db, services.secret, path.slice("cmi5/fetch/".length)));
  }
  if (path === "about") return reply(200, { version: ["1.0.3", "2.0.0"] }, "1.0.3");

  const version = acceptedVersion(request.headers.get("X-Experience-API-Version"));
  if (!version) return fail(400, "Send the X-Experience-API-Version header, with 1.0.3 or 2.0.0.");
  const who = await authenticate(services.db, request.headers.get("Authorization"));
  if (!who)
    return reply(401, { error: "Send valid credentials (HTTP Basic)." }, version, {
      "WWW-Authenticate": 'Basic realm="xAPI"',
    });
  const reading = method === "GET" || method === "HEAD";
  if (reading ? !who.canRead : !who.canWrite)
    return fail(
      403,
      reading ? "This connection may only send statements." : "This connection may only read statements.",
      version,
    );

  let bytes = new Uint8Array();
  if (!reading) {
    const read = await readWithin(request, MAX_BODY, (r) => r.arrayBuffer());
    if (!read) return fail(413, "That is more than 5 MB.", version);
    bytes = new Uint8Array(read);
  }
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";

  if (path === "statements") {
    if (reading) {
      const r = await findStatements(services.db, who, q, services.baseURL);
      if (!r.ok) return fail(r.status, r.message, version);
      return reply(200, r.body, version, { "X-Experience-API-Consistent-Through": new Date().toISOString() });
    }
    if (method !== "PUT" && method !== "POST")
      return fail(405, "Statements are sent with PUT or POST.", version);
    if (contentType.startsWith("multipart/"))
      return fail(400, "Attachments aren't supported by this record store yet.", version);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return fail(400, "The body isn't valid JSON.", version);
    }
    const putId = method === "PUT" ? q.get("statementId") : null;
    if (method === "PUT" && !(putId && UUID.test(putId)))
      return fail(400, "PUT needs a statementId that is a UUID.", version);
    if (method === "PUT" && Array.isArray(body)) return fail(400, "PUT takes one statement.", version);
    const list = Array.isArray(body) ? body : [body];
    if (who.kind === "session") {
      const over = await launchBudget(services.db, who.session, list.length);
      if (over) return fail(over.status, over.message, version, { "Retry-After": "60" });
    }
    const learner = who.kind === "session" ? await learnerFor(services, who) : undefined;
    const mastery =
      who.kind === "session"
        ? ((learner?.pkg.info as PackageInfo | undefined)?.masteryScore ??
          (await packageMastery(services, who)))
        : null;
    const r = await storeStatements(services, who, list, {
      putId: putId ?? undefined,
      version,
      check: who.kind === "session" ? sessionCheck(services.db, who.session, mastery) : undefined,
    });
    if (!r.ok) return fail(r.status, r.message, version);
    if (who.kind === "session") {
      const after = await afterStatements(services, who.session, r.stored, learner);
      if (after.attemptChanged && after.courseId)
        await refreshCompletion(services.db, who.session.userId, after.courseId, {
          siteName: services.siteName,
        });
    }
    return method === "PUT" ? reply(204, null, version) : reply(200, r.ids, version);
  }

  const docKind: DocKind | null =
    path === "activities/state"
      ? "state"
      : path === "activities/profile"
        ? "activity-profile"
        : path === "agents/profile"
          ? "agent-profile"
          : null;
  if (docKind) {
    const activityId = docKind === "agent-profile" ? "" : (q.get("activityId") ?? "");
    if (docKind !== "agent-profile" && !activityId) return fail(400, "activityId is needed.", version);
    let agent = "";
    if (docKind !== "activity-profile") {
      let parsed: unknown;
      try {
        parsed = JSON.parse(q.get("agent") ?? "");
      } catch {
        return fail(400, "agent must be a JSON agent.", version);
      }
      const key = agentKey(parsed);
      if (!key) return fail(400, "agent must have exactly one identifier.", version);
      agent = key;
    }
    const registration = docKind === "state" ? (q.get("registration") ?? "").toLowerCase() : "";
    if (registration && !UUID.test(registration)) return fail(400, "registration must be a UUID.", version);
    const idParam = docKind === "state" ? "stateId" : "profileId";
    const docId = q.get(idParam);
    const key = { kind: docKind, activityId, agentKey: agent, registration };
    const refused = documentRefusal(who, { ...key, docId }, !reading);
    if (refused) return fail(refused.status, refused.message, version);
    if (!reading && who.kind === "session") {
      const over = await launchBudget(services.db, who.session, 1);
      if (over) return fail(over.status, over.message, version, { "Retry-After": "60" });
    }
    if (reading) {
      if (!docId) return reply(200, await listDocuments(services.db, key, q.get("since")), version);
      const row = await getDocument(services.db, { ...key, docId });
      if (!row) return fail(404, "No such document.", version);
      return reply(200, docBody(row), version, {
        "Content-Type": row.contentType,
        ETag: `"${row.etag}"`,
        "Last-Modified": row.updatedAt.toUTCString(),
      });
    }
    if (method === "DELETE") {
      if (!docId && docKind !== "state") return fail(400, `${idParam} is needed.`, version);
      if (docId) {
        const row = await getDocument(services.db, { ...key, docId });
        const ifMatch = request.headers.get("If-Match");
        if (row && ifMatch && ifMatch !== `"${row.etag}"` && ifMatch !== "*")
          return fail(412, "The document has changed since you last read it.", version);
      }
      // Deleting all of a launch's state leaves cmi5's launch data, which only the LMS changes.
      await deleteDocuments(
        services.db,
        { ...key, docId },
        who.kind === "session" && who.session.kind === "cmi5" ? LAUNCH_DATA : undefined,
      );
      return reply(204, null, version);
    }
    if (method !== "PUT" && method !== "POST")
      return fail(405, "Documents are saved with PUT or POST.", version);
    if (!docId) return fail(400, `${idParam} is needed.`, version);
    const r = await saveDocument(
      services.db,
      { ...key, docId },
      {
        bytes,
        contentType: contentType || "application/octet-stream",
        merge: method === "POST",
        ifMatch: request.headers.get("If-Match"),
        ifNoneMatch: request.headers.get("If-None-Match"),
      },
    );
    if (!r.ok) return fail(r.status, r.message, version);
    return reply(204, null, version, { ETag: `"${r.etag}"` });
  }

  if (path === "activities" && reading) {
    const id = q.get("activityId");
    if (!id) return fail(400, "activityId is needed.", version);
    return reply(200, await activityFor(services.db, id), version);
  }
  if (path === "agents" && reading) {
    let agent: unknown;
    try {
      agent = JSON.parse(q.get("agent") ?? "");
    } catch {
      return fail(400, "agent must be a JSON agent.", version);
    }
    if (!isObj(agent) || !agentKey(agent))
      return fail(400, "agent must have exactly one identifier.", version);
    const person: Record<string, unknown> = { objectType: "Person" };
    for (const k of ["name", "mbox", "mbox_sha1sum", "openid", "account"])
      if (agent[k] !== undefined) person[k] = [agent[k]];
    return reply(200, person, version);
  }
  return fail(404, "The record store has no such resource.", version);
}

/** For a learner's launch: their course item and package, so their attempt can be kept. */
async function learnerFor(services: StoreServices, who: Extract<Who, { kind: "session" }>) {
  const s = who.session;
  if (!s.attemptId) return undefined;
  const [attempt] = await services.db
    .select()
    .from(scormAttempts)
    .where(eq(scormAttempts.id, s.attemptId))
    .limit(1);
  if (!attempt) return undefined;
  const lc = await learnerCourse(services.db, attempt.userId, attempt.courseId);
  const item = lc?.doc.modules.flatMap((m) => m.items).find((i) => i.id === attempt.itemId);
  const pkg = await getPackage(services.db, s.packageId);
  if (item?.kind !== "scorm" || !pkg) return undefined;
  return { item, pkg };
}

async function packageMastery(services: StoreServices, who: Extract<Who, { kind: "session" }>) {
  const pkg = await getPackage(services.db, who.session.packageId);
  return (pkg?.info as PackageInfo | undefined)?.masteryScore ?? null;
}

function pathOf(request: Request) {
  const p = new URL(request.url).pathname;
  return p.replace(/^\/xapi\/?/, "").replace(/\/$/, "");
}

/** Every answer names its caller only when the caller's website is on the record store's list (cors.ts). */
async function answer(request: Request, services: AppServices) {
  const res = await handle(request, services, pathOf(request));
  const allowed = await recordStoreOrigins(services.db, {
    siteOrigin: new URL(services.baseURL).origin,
    contentOrigin: services.content?.origin ?? null,
  });
  return withCors(res, request.headers.get("origin"), allowed);
}

export async function loader({ request, context }: Route.LoaderArgs) {
  return answer(request, context.get(servicesContext));
}

export async function action({ request, context }: Route.ActionArgs) {
  return answer(request, context.get(servicesContext));
}
