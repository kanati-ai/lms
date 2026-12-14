import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { DOC_LABELS, DOCS, type Doc } from "~/config/policies";
import { standardPrivacyNotice } from "~/config/standard-privacy";
import type { Actor } from "~/config/store.server";
import { auditEvents, deletionRequests, policyAcceptances, policyVersions, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { forget, remember, scopeOf } from "~/server/request-cache";

/** The terms of use and the privacy notice (docs/features/terms-and-privacy.md). */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };

export async function versions(db: Database, doc: Doc) {
  return db
    .select()
    .from(policyVersions)
    .where(eq(policyVersions.doc, doc))
    .orderBy(desc(policyVersions.version));
}

export async function currentVersion(db: Database, doc: Doc) {
  return remember(`policy:current:${scopeOf(db)}:${doc}`, () => readCurrentVersion(db, doc));
}

async function readCurrentVersion(db: Database, doc: Doc) {
  const [v] = await db
    .select()
    .from(policyVersions)
    .where(eq(policyVersions.doc, doc))
    .orderBy(desc(policyVersions.version))
    .limit(1);
  return v ?? null;
}

/** The oldest version a person may have accepted and still be up to date: the latest that asked everyone again. */
async function requiredVersion(db: Database, doc: Doc) {
  return remember(`policy:required:${scopeOf(db)}:${doc}`, () => readRequiredVersion(db, doc));
}

async function readRequiredVersion(db: Database, doc: Doc) {
  const [v] = await db
    .select({ version: policyVersions.version })
    .from(policyVersions)
    .where(and(eq(policyVersions.doc, doc), eq(policyVersions.reaccept, true)))
    .orderBy(desc(policyVersions.version))
    .limit(1);
  // None asks: a privacy notice published without asking anyone to confirm it (the organisation's choice).
  return v?.version ?? null;
}

/**
 * Whether the site has a published privacy notice. Until it has, people without administration permissions cannot
 * use the site (ASVS 8.3.3; app/routes/app/layout.tsx), and the dashboard asks for one.
 */
export async function privacyPublished(db: Database): Promise<boolean> {
  return (await currentVersion(db, "privacy")) !== null;
}

/**
 * For a demonstration site, whose people are made up: the standard privacy notice as the first version, published
 * without asking anyone to confirm it, so its learners can use the site. Nothing is changed once there is one.
 */
export async function ensureDemoPrivacy(db: Database, siteName: string) {
  if (await privacyPublished(db)) return;
  await db
    .insert(policyVersions)
    .values({
      doc: "privacy",
      version: 1,
      body: standardPrivacyNotice(siteName),
      changes: "",
      reaccept: false,
    })
    .onConflictDoNothing();
  forget("policy:");
}

/** Publishes the standard privacy notice as the first version, in one step; refused once there is one. */
export async function adoptStandardPrivacy(db: Database, actor: Actor, siteName: string) {
  if (await privacyPublished(db))
    return { ok: false as const, message: "There is already a privacy notice: edit a new version instead." };
  return publish(db, actor, "privacy", {
    body: standardPrivacyNotice(siteName),
    changes: "",
    reaccept: true,
  });
}

async function acceptedVersion(db: Database, userId: string, doc: Doc) {
  const [a] = await db
    .select({ version: sql<number>`max(${policyAcceptances.version})` })
    .from(policyAcceptances)
    .where(and(eq(policyAcceptances.userId, userId), eq(policyAcceptances.doc, doc)));
  return a?.version ?? null;
}

/** The documents a person must accept before carrying on, with what changed since the version they accepted. */
export async function outstanding(db: Database, userId: string) {
  const out = [];
  for (const doc of DOCS) {
    const needed = await requiredVersion(db, doc);
    if (needed === null) continue;
    const had = await acceptedVersion(db, userId, doc);
    if (had !== null && had >= needed) continue;
    const current = await currentVersion(db, doc);
    if (!current) continue;
    const changes =
      had === null
        ? []
        : (
            await db
              .select({ version: policyVersions.version, changes: policyVersions.changes })
              .from(policyVersions)
              .where(and(eq(policyVersions.doc, doc), sql`${policyVersions.version} > ${had}`))
              .orderBy(asc(policyVersions.version))
          )
            .filter((c) => c.changes.trim())
            .map((c) => ({ version: c.version, text: c.changes }));
    out.push({ doc, label: DOC_LABELS[doc], version: current.version, body: current.body, changes });
  }
  return out;
}

/** Records that a person accepted (or confirmed reading) the current versions they were shown. */
export async function accept(
  db: Database,
  userId: string,
  docs: { doc: Doc; version: number }[],
): Promise<Result> {
  const due = await outstanding(db, userId);
  for (const d of due)
    if (!docs.some((x) => x.doc === d.doc && x.version === d.version))
      return {
        ok: false,
        message: `Tick to show you ${d.doc === "terms" ? "accept the terms of use" : "have read the privacy notice"}.`,
      };
  for (const d of due) await db.insert(policyAcceptances).values({ userId, doc: d.doc, version: d.version });
  return { ok: true, message: "Thank you." };
}

export async function publish(
  db: Database,
  actor: Actor,
  doc: Doc,
  input: { body: string; changes: string; reaccept: boolean },
): Promise<Result<{ version: number }>> {
  const body = input.body.trim();
  if (!body) return { ok: false, message: "Write the text first." };
  if (body.length > 100_000) return { ok: false, message: "Keep the text under 100,000 characters." };
  const changes = input.changes.trim().slice(0, 1_000);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`policy:${doc}`}))`);
    const [last] = await tx
      .select({ version: policyVersions.version })
      .from(policyVersions)
      .where(eq(policyVersions.doc, doc))
      .orderBy(desc(policyVersions.version))
      .limit(1);
    const version = (last?.version ?? 0) + 1;
    // The first version of the terms always has to be accepted; whether people confirm reading a privacy notice is
    // the organisation's choice (ASVS 8.3.3).
    const reaccept = version === 1 && doc === "terms" ? true : input.reaccept;
    await tx.insert(policyVersions).values({ doc, version, body, changes, reaccept, publishedBy: actor.id });
    forget("policy:");
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "policy.publish",
      target: `${DOC_LABELS[doc]} version ${version}`,
      details: { doc, version, reaccept },
    });
    return {
      ok: true as const,
      version,
      message: `${DOC_LABELS[doc]} version ${version} is live.${reaccept ? " Everyone will be asked to accept it when they next sign in." : ""}`,
    };
  });
}

/** For the Terms and privacy page: each document's versions and how many active people are up to date. */
export async function overview(db: Database) {
  const [people] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(user)
    .where(sql`coalesce(${user.banned}, false) = false`);
  const out = [];
  for (const doc of DOCS) {
    const list = await db
      .select({ v: policyVersions, by: user.name })
      .from(policyVersions)
      .leftJoin(user, eq(user.id, policyVersions.publishedBy))
      .where(eq(policyVersions.doc, doc))
      .orderBy(desc(policyVersions.version));
    const needed = await requiredVersion(db, doc);
    const [upToDate] =
      needed === null
        ? [{ n: 0 }]
        : await db
            .select({ n: sql<number>`count(distinct ${policyAcceptances.userId})::int` })
            .from(policyAcceptances)
            .innerJoin(user, eq(user.id, policyAcceptances.userId))
            .where(
              and(
                eq(policyAcceptances.doc, doc),
                sql`${policyAcceptances.version} >= ${needed}`,
                sql`coalesce(${user.banned}, false) = false`,
              ),
            );
    out.push({
      doc,
      label: DOC_LABELS[doc],
      versions: list.map((r) => ({
        version: r.v.version,
        body: r.v.body,
        changes: r.v.changes,
        reaccept: r.v.reaccept,
        publishedAt: r.v.publishedAt.toISOString(),
        by: r.by ?? "",
      })),
      upToDate: upToDate?.n ?? 0,
      people: people?.n ?? 0,
    });
  }
  return out;
}

/** Every acceptance, for the download. */
export async function acceptanceLog(db: Database) {
  const rows = await db
    .select({ a: policyAcceptances, name: user.name, email: user.email })
    .from(policyAcceptances)
    .innerJoin(user, eq(user.id, policyAcceptances.userId))
    .orderBy(desc(policyAcceptances.acceptedAt));
  return rows.map((r) => ({
    name: r.name,
    email: r.email,
    document: DOC_LABELS[r.a.doc as Doc] ?? r.a.doc,
    version: r.a.version,
    accepted: r.a.acceptedAt.toISOString(),
  }));
}

/** One person's acceptances, newest first. */
export async function acceptancesOf(db: Database, userId: string) {
  const rows = await db
    .select()
    .from(policyAcceptances)
    .where(eq(policyAcceptances.userId, userId))
    .orderBy(desc(policyAcceptances.acceptedAt));
  return rows.map((r) => ({
    doc: r.doc as Doc,
    label: DOC_LABELS[r.doc as Doc] ?? r.doc,
    version: r.version,
    acceptedAt: r.acceptedAt.toISOString(),
  }));
}

// ---- Requests to delete an account ----

export async function requestDeletion(db: Database, userId: string): Promise<Result> {
  const [open] = await db
    .select({ id: deletionRequests.id })
    .from(deletionRequests)
    .where(and(eq(deletionRequests.userId, userId), isNull(deletionRequests.closedAt)))
    .limit(1);
  if (open) return { ok: true, message: "You have already asked. An administrator will contact you." };
  await db.insert(deletionRequests).values({ userId });
  const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  await db.insert(auditEvents).values({
    actorId: userId,
    actorKind: "person",
    action: "person.deletion-request",
    target: u?.name ?? "",
    details: { userId },
  });
  return { ok: true, message: "Your request has been sent. An administrator will contact you to confirm." };
}

export async function openRequest(db: Database, userId: string) {
  const [r] = await db
    .select()
    .from(deletionRequests)
    .where(and(eq(deletionRequests.userId, userId), isNull(deletionRequests.closedAt)))
    .limit(1);
  return r ? { requestedAt: r.requestedAt.toISOString() } : null;
}

export async function openRequests(db: Database) {
  const rows = await db
    .select({ r: deletionRequests, name: user.name })
    .from(deletionRequests)
    .innerJoin(user, eq(user.id, deletionRequests.userId))
    .where(isNull(deletionRequests.closedAt))
    .orderBy(asc(deletionRequests.requestedAt));
  return rows.map((x) => ({ userId: x.r.userId, name: x.name, requestedAt: x.r.requestedAt.toISOString() }));
}

export async function closeRequest(
  db: Database,
  actor: Actor,
  userId: string,
  note: string,
): Promise<Result> {
  const closed = await db
    .update(deletionRequests)
    .set({ closedAt: new Date(), closedBy: actor.id, note: note.trim().slice(0, 1_000) })
    .where(and(eq(deletionRequests.userId, userId), isNull(deletionRequests.closedAt)))
    .returning({ id: deletionRequests.id });
  if (closed.length === 0) return { ok: false, message: "There is no open request to close." };
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "person.deletion-request-closed",
    target: userId,
    details: { userId, note: note.trim().slice(0, 1_000) },
  });
  return { ok: true, message: "The request has been closed." };
}

export { DOC_ACTION, DOC_LABELS, DOCS, type Doc, isDoc } from "~/config/policies";
