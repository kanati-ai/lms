import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Item } from "~/config/course-model";
import type { PackageInfo } from "~/config/scorm-package";
import type { ScormData } from "~/config/scorm-runtime";
import { loadSettings } from "~/config/store.server";
import { scormAttempts, xapiSessions, xapiStatements } from "~/db/schema";
import { packageToken } from "~/server/content.server";
import { previousSecretFor } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import type { PackageRow } from "~/server/scorm.server";
import { saveAttempt } from "~/server/scorm.server";
import {
  agentKey,
  CMI5,
  categories,
  durationSeconds,
  isObj,
  isoDuration,
  type Obj,
  objectIdOf,
  registrationOf,
  resultOf,
  type Statement,
  VERBS,
  verbOf,
} from "./statements";
import {
  basicToken,
  countableFor,
  type DocKey,
  openSessions,
  randomSecret,
  type SessionRow,
  type StoreServices,
  saveDocument,
  sha256,
  storeStatements,
  XAPI_PATH,
} from "./store.server";

/**
 * Launching cmi5 and xAPI courses (decision 0016) and keeping their results: cmi5's launch sequence (launched,
 * launch data, one-time token, abandoned), its rules for what an AU may send, "satisfied", and the attempt kept in
 * the form SCORM 2004 results are, so the rest of the LMS treats every format alike.
 */

type ScormItem = Extract<Item, { kind: "scorm" }>;
export type LaunchServices = StoreServices & { content?: { origin: string; secret: string } };

const SESSION_HOURS = 12;
const LMS = { kind: "lms" } as const;

/** The learner as the site names them to courses: an account on the site, never their name or email address. */
export const actorFor = (baseURL: string, userId: string) => ({
  objectType: "Agent",
  account: { homePage: baseURL, name: userId },
});

/** The id the LMS gives an AU (cmi5 says it must differ from the AU's own id), and its course. */
export const auActivityId = (baseURL: string, place: string) =>
  `${baseURL.replace(/\/$/, "")}/xapi/activity/${place}`;

const verbDisplay = (v: string) => ({ "en-GB": v.split("/").pop() ?? v });

export type LaunchResult =
  | { ok: true; sessionId: string; url: string; external: boolean; ownWindow: boolean }
  | { ok: false; message: string };

/**
 * Starts a launch. For a learner, `attemptId` is their attempt (its id is the registration); for a preview or test
 * run it is null and nothing is kept against anyone. `place` makes the LMS's activity id (course and item).
 */
export async function launch(
  services: LaunchServices,
  input: {
    userId: string;
    pkg: PackageRow;
    attemptId: string | null;
    place: string;
    mode: "Normal" | "Browse" | "Review";
    returnURL?: string;
    learner?: { item: ScormItem; pkg: PackageRow };
  },
): Promise<LaunchResult> {
  const { db, baseURL } = services;
  const info = input.pkg.info as PackageInfo;
  const x = info.xapi;
  if (!x || (input.pkg.version !== "cmi5" && input.pkg.version !== "xapi"))
    return { ok: false, message: "This isn't a cmi5 or xAPI package." };
  if (!x.external && !services.content)
    return { ok: false, message: "The site's content address for course packages is not set up." };
  const kind = input.pkg.version;
  // The older xAPI launch puts the credential in the course's address (ASVS 3.1.1): only when the site allows it.
  if (kind === "xapi" && !(await loadSettings(db, services.siteName)).courseKit.olderXapiLaunch)
    return {
      ok: false,
      message:
        "This course uses the older xAPI launch, which puts a sign-in credential in the course's address. An administrator can allow it under Package check rules; a cmi5 version of the course needs nothing switched on.",
    };
  const registration = input.attemptId ?? crypto.randomUUID();
  const activityId = kind === "cmi5" ? auActivityId(baseURL, input.place) : x.auId;
  const actor = actorFor(baseURL, input.userId);
  // The token's secret is derived from the site's secret, so it is never stored; only its hash is.
  const sessionId = crypto.randomUUID();
  const secret = await sessionSecret(services.secret, sessionId);
  const fetchCode = randomSecret(18);
  // cmi5: launching again while a session is open abandons the earlier one.
  if (kind === "cmi5") for (const old of await openSessions(db, registration)) await abandon(services, old);
  const [session] = await db
    .insert(xapiSessions)
    .values({
      id: sessionId,
      userId: input.userId,
      packageId: input.pkg.id,
      attemptId: input.attemptId,
      registration,
      activityId,
      actor,
      kind,
      launchMode: input.mode,
      tokenHash: await sha256(secret),
      fetchHash: kind === "cmi5" ? await sha256(fetchCode) : null,
      expiresAt: new Date(Date.now() + SESSION_HOURS * 3_600_000),
    })
    .returning();
  if (!session) return { ok: false, message: "The course couldn't be started." };
  const endpoint = new URL(XAPI_PATH, baseURL).href;
  const base = x.external
    ? info.launch
    : `${services.content?.origin}/p/${await packageToken(services.content?.secret as string, input.pkg.id)}/${info.launch}`;
  const url = new URL(base);
  if (kind === "cmi5") {
    const scaled = info.masteryScore === null ? null : info.masteryScore / 100;
    const contextTemplate = {
      contextActivities: { grouping: [{ id: x.auId }] },
      extensions: { [CMI5.sessionId]: session.id },
    };
    await storeStatements(
      services,
      LMS,
      [
        {
          actor,
          verb: { id: VERBS.launched, display: verbDisplay("launched") },
          object: { objectType: "Activity", id: activityId },
          context: {
            registration,
            contextActivities: { category: [{ id: CMI5.category }], grouping: [{ id: x.auId }] },
            extensions: {
              [CMI5.sessionId]: session.id,
              [CMI5.launchMode]: input.mode,
              [CMI5.launchUrl]: `${url.origin}${url.pathname}`,
              [CMI5.moveOnExt]: x.moveOn,
              ...(scaled === null ? {} : { [CMI5.masteryScore]: scaled }),
              ...(info.launchData ? { [CMI5.launchParameters]: info.launchData } : {}),
            },
          },
        },
      ],
      { version: "1.0.3" },
    );
    const launchData = {
      contextTemplate,
      launchMode: input.mode,
      launchMethod: x.launchMethod,
      moveOn: x.moveOn,
      ...(scaled === null ? {} : { masteryScore: scaled }),
      ...(info.launchData ? { launchParameters: info.launchData } : {}),
      ...(input.returnURL ? { returnURL: input.returnURL } : {}),
      ...(x.entitlementKey ? { entitlementKey: { courseStructure: x.entitlementKey } } : {}),
    };
    const key: DocKey = {
      kind: "state",
      activityId,
      agentKey: agentKey(actor) as string,
      registration,
      docId: "LMS.LaunchData",
    };
    await saveDocument(db, key, {
      bytes: new TextEncoder().encode(JSON.stringify(launchData)),
      contentType: "application/json",
      merge: false,
      ifMatch: null,
      ifNoneMatch: null,
    });
    const prefs: DocKey = {
      kind: "agent-profile",
      activityId: "",
      agentKey: agentKey(actor) as string,
      registration: "",
      docId: "cmi5LearnerPreferences",
    };
    await saveDocument(db, prefs, {
      bytes: new TextEncoder().encode(JSON.stringify({ languagePreference: "en-GB", audioPreference: "on" })),
      contentType: "application/json",
      merge: true,
      ifMatch: null,
      ifNoneMatch: null,
    });
    url.searchParams.set("endpoint", endpoint);
    url.searchParams.set("fetch", new URL(`${XAPI_PATH}cmi5/fetch/${session.id}.${fetchCode}`, baseURL).href);
    url.searchParams.set("actor", JSON.stringify(actor));
    url.searchParams.set("registration", registration);
    url.searchParams.set("activityId", activityId);
    // A course that needs nothing to move on is satisfied as soon as it is launched.
    if (x.moveOn === "NotApplicable") await afterStatements(services, session, [], input.learner);
  } else {
    url.searchParams.set("endpoint", endpoint);
    url.searchParams.set("auth", `Basic ${basicToken(session.id, secret)}`);
    url.searchParams.set("actor", JSON.stringify(actor));
    url.searchParams.set("registration", registration);
    url.searchParams.set("activity_id", activityId);
  }
  return {
    ok: true,
    sessionId: session.id,
    url: url.href,
    external: x.external,
    ownWindow: x.launchMethod === "OwnWindow",
  };
}

/** The secret behind a launch's token, from the site's secret and the session's id. */
async function sessionSecret(siteSecret: string, sessionId: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(siteSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`xapi-session:${sessionId}`)),
  );
  return btoa(String.fromCharCode(...sig))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** cmi5's fetch address: the launch's token, once. Errors come back as cmi5 describes (status 200, error-code). */
export async function fetchToken(
  db: Database,
  siteSecret: string,
  code: string,
): Promise<{ "auth-token": string } | { "error-code": string; "error-text": string }> {
  const [id, secretCode] = code.split(".");
  const invalid = { "error-code": "2", "error-text": "That fetch address isn't valid." };
  if (!id || !secretCode || !/^[0-9a-f-]{36}$/.test(id)) return invalid;
  const [s] = await db.select().from(xapiSessions).where(eq(xapiSessions.id, id)).limit(1);
  if (!s?.fetchHash || s.fetchHash !== (await sha256(secretCode))) return invalid;
  if (s.fetchedAt || s.abandonedAt || s.terminatedAt || s.expiresAt < new Date())
    return {
      "error-code": "1",
      "error-text": "The authorization token has already been returned, or the session has ended.",
    };
  const [claimed] = await db
    .update(xapiSessions)
    .set({ fetchedAt: new Date() })
    .where(and(eq(xapiSessions.id, id), isNull(xapiSessions.fetchedAt)))
    .returning({ id: xapiSessions.id });
  if (!claimed)
    return { "error-code": "1", "error-text": "The authorization token has already been returned." };
  // A launch made just before the site's secret changed (decision 0039) was given a token from the previous secret;
  // the session keeps the token's hash, so the one that matches it is returned.
  let token = await sessionSecret(siteSecret, s.id);
  const previous = previousSecretFor(siteSecret);
  if (previous && (await sha256(token)) !== s.tokenHash) {
    const old = await sessionSecret(previous, s.id);
    if ((await sha256(old)) === s.tokenHash) token = old;
  }
  return { "auth-token": basicToken(s.id, token) };
}

async function abandon(services: StoreServices, s: SessionRow) {
  const seconds = Math.max(0, (s.lastAt.getTime() - s.launchedAt.getTime()) / 1000);
  await services.db.update(xapiSessions).set({ abandonedAt: new Date() }).where(eq(xapiSessions.id, s.id));
  await storeStatements(
    services,
    LMS,
    [
      {
        actor: s.actor as Obj,
        verb: { id: VERBS.abandoned, display: verbDisplay("abandoned") },
        object: { objectType: "Activity", id: s.activityId },
        result: { duration: isoDuration(seconds) },
        context: {
          registration: s.registration,
          contextActivities: { category: [{ id: CMI5.category }] },
          extensions: { [CMI5.sessionId]: s.id },
        },
      },
    ],
    { version: "1.0.3" },
  );
}

const CMI5_DEFINED = new Set<string>([
  VERBS.initialized,
  VERBS.completed,
  VERBS.passed,
  VERBS.failed,
  VERBS.terminated,
]);

/** What a cmi5 registration has already recorded (not voided), from its own launches and the LMS only. */
async function registrationVerbs(db: Database, s: SessionRow) {
  const rows = await db
    .select({ verb: xapiStatements.verbId })
    .from(xapiStatements)
    .where(
      and(
        countableFor(db, s),
        inArray(xapiStatements.verbId, [VERBS.completed, VERBS.passed, VERBS.failed, VERBS.satisfied]),
      ),
    );
  return new Set(rows.map((r) => r.verb));
}

/**
 * cmi5's rules for what an AU may send in a session (section 9.3 of the specification): null if the statement may
 * be stored, or why not. `seen` holds what this batch has already added.
 */
export async function cmi5Refusal(
  db: Database,
  s: SessionRow,
  st: Statement,
  seen: { verbs: Set<string>; initialized: boolean; terminated: boolean },
  masteryScore: number | null,
): Promise<string | null> {
  const verb = verbOf(st);
  const defined = CMI5_DEFINED.has(verb) && categories(st).includes(CMI5.category);
  // The store refuses another registration; one left out is allowed, except on statements cmi5 defines.
  if (registrationOf(st) !== s.registration)
    return defined ? "cmi5 statements must carry the launch's registration." : null;
  if (s.terminatedAt || seen.terminated)
    return "The session has ended (terminated), so nothing more can be recorded for it.";
  if (!s.initializedAt && !seen.initialized && verb !== VERBS.initialized)
    return "The first statement of a cmi5 session must be initialized.";
  if (!defined) return null;
  if (verb === VERBS.initialized && (s.initializedAt || seen.initialized))
    return "The session has already been initialized.";
  if (objectIdOf(st) !== s.activityId)
    return "cmi5 statements must be about the launched activity (its activityId).";
  if (s.launchMode !== "Normal" && verb !== VERBS.initialized && verb !== VERBS.terminated)
    return `In ${s.launchMode} mode a course may only send initialized and terminated.`;
  const before = new Set([...(await registrationVerbs(db, s)), ...seen.verbs]);
  const scaled = (resultOf(st).score as Obj | undefined)?.scaled;
  if (verb === VERBS.completed && before.has(VERBS.completed))
    return "This registration has already recorded completed.";
  if (verb === VERBS.passed) {
    if (before.has(VERBS.passed)) return "This registration has already recorded passed.";
    if (masteryScore !== null && typeof scaled === "number" && scaled * 100 < masteryScore)
      return "A passed statement's score must be at least the pass mark (masteryScore).";
  }
  if (verb === VERBS.failed) {
    if (before.has(VERBS.passed)) return "failed can't follow passed in a registration.";
    if (masteryScore !== null && typeof scaled === "number" && scaled * 100 >= masteryScore)
      return "A failed statement's score must be below the pass mark (masteryScore).";
  }
  if (
    (verb === VERBS.passed || verb === VERBS.failed) &&
    (seen.verbs.has(VERBS.passed) || seen.verbs.has(VERBS.failed))
  )
    return "Only one of passed and failed may be sent in a session.";
  return null;
}

/** A check for storeStatements that applies cmi5's rules to a launch session, and remembers refusals for test runs. */
export function sessionCheck(db: Database, session: SessionRow, masteryScore: number | null) {
  const seen = { verbs: new Set<string>(), initialized: false, terminated: false };
  let fresh: SessionRow | null = null;
  return async (st: Statement) => {
    if (session.kind !== "cmi5") return null;
    // The session as it is now, not as it was when the request began.
    fresh ??=
      (await db.select().from(xapiSessions).where(eq(xapiSessions.id, session.id)).limit(1))[0] ?? session;
    const s = fresh;
    const why = await cmi5Refusal(db, s, st, seen, masteryScore);
    if (why) {
      const refused = [
        ...((s.refused as unknown[]) ?? []),
        { verb: verbOf(st), reason: why, at: new Date().toISOString() },
      ].slice(-50);
      await db.update(xapiSessions).set({ refused }).where(eq(xapiSessions.id, s.id));
      return why;
    }
    const verb = verbOf(st);
    if (registrationOf(st) === s.registration) {
      if (verb === VERBS.initialized) seen.initialized = true;
      if (verb === VERBS.terminated) seen.terminated = true;
      seen.verbs.add(verb);
    }
    return null;
  };
}

function moveOnMet(moveOn: string, d: ScormData) {
  const done = d["cmi.completion_status"] === "completed";
  const passed = d["cmi.success_status"] === "passed";
  if (moveOn === "Passed") return passed;
  if (moveOn === "Completed") return done;
  if (moveOn === "CompletedAndPassed") return done && passed;
  if (moveOn === "CompletedOrPassed") return done || passed;
  return true;
}

/**
 * What a launch's registration adds up to, from every statement its own launches (and the LMS) stored for it, so
 * the order they arrive in, and requests arriving together, don't matter; statements from other tools or other
 * launches never count. In the form SCORM 2004 results are kept.
 */
async function resultsFor(db: Database, s: SessionRow): Promise<{ data: ScormData; statements: number }> {
  const rows = await db
    .select({ statement: xapiStatements.statement, sessionId: xapiStatements.sessionId })
    .from(xapiStatements)
    .where(countableFor(db, s))
    .orderBy(asc(xapiStatements.stored));
  const data: ScormData = {};
  let statements = 0;
  for (const { statement, sessionId } of rows) {
    const st = statement as Statement;
    if (sessionId === s.id) statements += 1;
    const verb = verbOf(st);
    const r = resultOf(st);
    if (verb === VERBS.terminated && sessionId === s.id) {
      const secs = durationSeconds(r.duration);
      if (secs !== null) data["cmi.session_time"] = isoDuration(secs);
    }
    if (objectIdOf(st) !== s.activityId || verb === VERBS.launched || verb === VERBS.abandoned) continue;
    if (!data["cmi.completion_status"]) data["cmi.completion_status"] = "incomplete";
    if (verb === VERBS.completed || r.completion === true) data["cmi.completion_status"] = "completed";
    if (verb === VERBS.passed || (s.kind === "xapi" && r.success === true))
      data["cmi.success_status"] = "passed";
    if (
      (verb === VERBS.failed || (s.kind === "xapi" && r.success === false)) &&
      data["cmi.success_status"] !== "passed"
    )
      data["cmi.success_status"] = "failed";
    const score = isObj(r.score) ? r.score : null;
    if (score && typeof score.scaled === "number") data["cmi.score.scaled"] = String(score.scaled);
    else if (
      score &&
      typeof score.raw === "number" &&
      typeof score.max === "number" &&
      score.max > ((score.min as number) ?? 0)
    ) {
      data["cmi.score.raw"] = String(score.raw);
      data["cmi.score.min"] = String(score.min ?? 0);
      data["cmi.score.max"] = String(score.max);
    }
    const ext = isObj(r.extensions) ? r.extensions : {};
    if (typeof ext[CMI5.progress] === "number")
      data["cmi.progress_measure"] = String((ext[CMI5.progress] as number) / 100);
  }
  return { data, statements };
}

/**
 * After a launch's statements are stored: what they mean for the session and the learner's attempt, and cmi5's
 * "satisfied". Returns the course to refresh completion for, if the attempt changed.
 */
export async function afterStatements(
  services: StoreServices,
  session: SessionRow,
  stored: Statement[],
  learner?: { item: ScormItem; pkg: PackageRow },
): Promise<{ attemptChanged: boolean; courseId: string | null }> {
  const { db } = services;
  const mine = stored.filter((st) => s0(st, session));
  const initialized = mine.some((st) => verbOf(st) === VERBS.initialized);
  const terminated = mine.some(
    (st) =>
      verbOf(st) === VERBS.terminated ||
      (session.kind === "xapi" &&
        ["http://adlnet.gov/expapi/verbs/exited", "http://adlnet.gov/expapi/verbs/suspended"].includes(
          verbOf(st),
        )),
  );
  const x = learner ? (learner.pkg.info as PackageInfo).xapi : null;
  const moveOn = session.kind === "cmi5" ? (x?.moveOn ?? "CompletedOrPassed") : "CompletedOrPassed";
  const { data, statements } = await resultsFor(db, session);
  if (session.kind === "cmi5" && moveOn === "NotApplicable" && data["cmi.completion_status"] !== "completed")
    data["cmi.completion_status"] = "completed";
  const met = moveOnMet(moveOn, data);
  // Left to carry on later unless the course's rule is met.
  data["cmi.exit"] = met ? "normal" : "suspend";
  const [s] = await db
    .update(xapiSessions)
    .set({
      data,
      statements,
      lastAt: new Date(),
      ...(initialized ? { initializedAt: new Date() } : {}),
      ...(terminated ? { terminatedAt: new Date() } : {}),
    })
    .where(eq(xapiSessions.id, session.id))
    .returning();
  if (!s) return { attemptChanged: false, courseId: null };
  if (s.kind === "cmi5" && met && !s.satisfiedAt) {
    const [claimed] = await db
      .update(xapiSessions)
      .set({ satisfiedAt: new Date() })
      .where(and(eq(xapiSessions.id, s.id), isNull(xapiSessions.satisfiedAt)))
      .returning({ id: xapiSessions.id });
    const already = (await registrationVerbs(db, s)).has(VERBS.satisfied);
    if (claimed && !already)
      await storeStatements(
        services,
        LMS,
        [
          {
            actor: s.actor as Obj,
            verb: { id: VERBS.satisfied, display: verbDisplay("satisfied") },
            object: {
              objectType: "Activity",
              id: `${s.activityId}/course`,
              definition: { type: CMI5.courseType },
            },
            context: {
              registration: s.registration,
              contextActivities: {
                category: [{ id: CMI5.category }],
                grouping: x ? [{ id: x.courseId }] : [],
              },
              extensions: { [CMI5.sessionId]: s.id },
            },
          },
        ],
        { version: "1.0.3" },
      );
  }
  if (!s.attemptId || !learner) return { attemptChanged: false, courseId: null };
  const [attempt] = await db.select().from(scormAttempts).where(eq(scormAttempts.id, s.attemptId)).limit(1);
  if (!attempt || attempt.endedAt) return { attemptChanged: false, courseId: attempt?.courseId ?? null };
  const r = await saveAttempt(db, attempt.id, attempt.userId, data, {
    terminated: terminated || met,
    version: "2004",
    item: learner.item,
    pkg: learner.pkg,
  });
  return { attemptChanged: r.ok, courseId: attempt.courseId };
}

/** Whether a stored statement belongs to this launch's registration. */
const s0 = (st: Statement, s: SessionRow) => s.kind !== "cmi5" || registrationOf(st) === s.registration;
