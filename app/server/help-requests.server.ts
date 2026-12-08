import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { channelsOf } from "~/config/help";
import { isOwnPath } from "~/config/next";
import { type CustomType, userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { user } from "~/db/auth-schema";
import {
  auditEvents,
  groupManagers,
  groupMembers,
  groups,
  helpRequestMessages,
  helpRequests,
} from "~/db/schema";
import type { Database } from "~/server/db";
import { queueEmails } from "~/server/email-queue.server";

/**
 * Help requests (docs/features/learner-journey.md, section 10). A learner asks from any page and the page
 * comes with the question; administrators, or each group's lead when the site is set up that way (with
 * administrators as a fallback), reply and close. The learner gets each reply as a notification and an email.
 */

export type Place = { path: string; label: string; courseId: string | null; itemId: string | null };
type Who = { id: string; role: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A place as sent by the page, kept only if it is a page on this site. */
export function cleanPlace(raw: {
  path?: unknown;
  label?: unknown;
  courseId?: unknown;
  itemId?: unknown;
}): Place {
  const path = String(raw.path ?? "");
  const okPath = isOwnPath(path) && path.length <= 300 ? path : "";
  const courseId = String(raw.courseId ?? "");
  const itemId = String(raw.itemId ?? "");
  return {
    path: okPath,
    label: String(raw.label ?? "")
      .trim()
      .slice(0, 200),
    courseId: UUID.test(courseId) ? courseId : null,
    itemId: /^[a-z0-9-]{1,64}$/.test(itemId) ? itemId : null,
  };
}

async function admins(db: Database, custom: CustomType[]) {
  const people = await db
    .select({ id: user.id, email: user.email, role: user.role, banned: user.banned })
    .from(user);
  return people.filter((p) => !p.banned && userTypeOf(p.role, custom).permissions.includes("people.manage"));
}

/** The leads and managers of the groups a person belongs to. */
async function leadsOf(db: Database, learnerId: string) {
  const mine = (
    await db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, learnerId))
  ).map((g) => g.id);
  if (!mine.length) return [];
  const leads = await db
    .select({ id: user.id, email: user.email, banned: user.banned })
    .from(groups)
    .innerJoin(user, eq(user.id, groups.leadUserId))
    .where(inArray(groups.id, mine));
  const managers = await db
    .select({ id: user.id, email: user.email, banned: user.banned })
    .from(groupManagers)
    .innerJoin(user, eq(user.id, groupManagers.userId))
    .where(inArray(groupManagers.groupId, mine));
  const seen = new Map<string, { id: string; email: string }>();
  for (const p of [...leads, ...managers]) if (!p.banned && p.id !== learnerId) seen.set(p.id, p);
  return [...seen.values()];
}

/** Who answers a person's requests, as the site is set now. */
export async function answerersFor(db: Database, learnerId: string, siteName?: string) {
  const s = await loadSettings(db, siteName);
  const custom = s.userTypes.custom as CustomType[];
  if (s.help.answeredBy === "groupLeads") {
    const leads = await leadsOf(db, learnerId);
    if (leads.length) return leads;
  }
  return (await admins(db, custom)).filter((p) => p.id !== learnerId);
}

/** Whether someone may see and answer a request: an administrator, or a lead of the person's group. */
export async function canAnswer(db: Database, who: Who, learnerId: string, siteName?: string) {
  const s = await loadSettings(db, siteName);
  if (userTypeOf(who.role, s.userTypes.custom as CustomType[]).permissions.includes("people.manage"))
    return true;
  if (s.help.answeredBy !== "groupLeads" || who.id === learnerId) return false;
  return (await leadsOf(db, learnerId)).some((p) => p.id === who.id);
}

export async function askForHelp(
  db: Database,
  asker: { id: string; name: string; email: string },
  message: string,
  place: Place,
  siteName?: string,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const body = message.trim();
  if (!body) return { ok: false, message: "Write your question." };
  if (body.length > 4000) return { ok: false, message: "Keep your question under 4,000 characters." };
  const s = await loadSettings(db, siteName);
  const channels = channelsOf(s.help, s.site.supportEmail);
  if (!channels.requestsOn) return { ok: false, message: "Help requests are not switched on." };
  // A few minutes between requests stops a page from flooding whoever answers.
  const [recent] = await db
    .execute<{ n: number }>(
      sql`select count(*)::int as n from help_requests where user_id = ${asker.id} and created_at > now() - interval '1 hour'`,
    )
    .then((r) => (r as unknown as { rows: { n: number }[] }).rows);
  if ((recent?.n ?? 0) >= 10)
    return { ok: false, message: "You have asked several questions this hour. Please wait for a reply." };
  const [row] = await db
    .insert(helpRequests)
    .values({
      userId: asker.id,
      path: place.path,
      placeLabel: place.label,
      courseId: place.courseId,
      itemId: place.itemId,
    })
    .returning({ id: helpRequests.id });
  if (!row) return { ok: false, message: "Your question could not be sent." };
  await db.insert(helpRequestMessages).values({ requestId: row.id, authorId: asker.id, body });
  // With no other way set up to reach anyone, the administrators are always emailed.
  if (s.notifications.helpRequest.on || channels.fallback) {
    const to = await answerersFor(db, asker.id, siteName);
    await queueEmails(
      db,
      asker.id,
      to.map((p) => ({
        kind: "helpRequest" as const,
        userId: p.id,
        toEmail: p.email,
        ref: row.id,
        data: {
          requestId: row.id,
          sender: asker.name || asker.email,
          place: place.label || "the site",
          message: body.slice(0, 1000),
        },
      })),
    );
  }
  return { ok: true, id: row.id };
}

export async function requestById(db: Database, id: string) {
  if (!UUID.test(id)) return null;
  const [r] = await db
    .select({ r: helpRequests, name: user.name, email: user.email })
    .from(helpRequests)
    .innerJoin(user, eq(user.id, helpRequests.userId))
    .where(eq(helpRequests.id, id))
    .limit(1);
  if (!r) return null;
  const messages = await db
    .select({
      id: helpRequestMessages.id,
      body: helpRequestMessages.body,
      at: helpRequestMessages.createdAt,
      authorId: helpRequestMessages.authorId,
      name: user.name,
    })
    .from(helpRequestMessages)
    .leftJoin(user, eq(user.id, helpRequestMessages.authorId))
    .where(eq(helpRequestMessages.requestId, id))
    .orderBy(asc(helpRequestMessages.createdAt));
  return {
    id: r.r.id,
    userId: r.r.userId,
    name: r.name,
    email: r.email,
    path: r.r.path,
    place: r.r.placeLabel,
    courseId: r.r.courseId,
    status: r.r.status as "new" | "answered" | "closed",
    createdAt: r.r.createdAt.toISOString(),
    messages: messages.map((m) => ({
      id: m.id,
      body: m.body,
      at: m.at.toISOString(),
      fromAsker: m.authorId === r.r.userId,
      name: m.name ?? "Someone",
    })),
  };
}
export type HelpRequest = NonNullable<Awaited<ReturnType<typeof requestById>>>;

/**
 * A message on a help request. `side` says which side of it the message is on: "answer" from the Help requests
 * pages that answer it, "ask" from the person's own page. An administrator who asked for help and then answers
 * their own request from the answering side marks it answered, as anyone else's answer does. Without `side`, a
 * message from the person who asked is a follow-up.
 */
export async function replyToRequest(
  db: Database,
  actor: { id: string; name: string },
  id: string,
  message: string,
  siteName?: string,
  side?: "answer" | "ask",
): Promise<{ ok: boolean; message: string }> {
  const body = message.trim();
  if (!body) return { ok: false, message: "Write your reply." };
  if (body.length > 4000) return { ok: false, message: "Keep your reply under 4,000 characters." };
  const r = await requestById(db, id);
  if (!r) return { ok: false, message: "That request could not be found." };
  const fromAsker = side ? side === "ask" : actor.id === r.userId;
  const [m] = await db
    .insert(helpRequestMessages)
    .values({ requestId: id, authorId: actor.id, body })
    .returning({ id: helpRequestMessages.id });
  // A reply from whoever answers marks it answered; a follow-up from the person opens it again.
  await db
    .update(helpRequests)
    .set({ status: fromAsker ? "new" : "answered", updatedAt: new Date(), closedAt: null })
    .where(eq(helpRequests.id, id));
  const s = await loadSettings(db, siteName);
  if (!fromAsker) {
    await db.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: "person",
      action: "help.reply",
      target: r.email,
      details: { requestId: id },
    });
    if (s.notifications.helpReply.on)
      await queueEmails(db, actor.id, [
        {
          kind: "helpReply",
          userId: r.userId,
          toEmail: r.email,
          ref: m?.id ?? null,
          data: {
            requestId: id,
            sender: actor.name || "Support",
            place: r.place || "the site",
            message: body.slice(0, 1000),
          },
        },
      ]);
  } else if (s.notifications.helpRequest.on) {
    const to = await answerersFor(db, r.userId, siteName);
    await queueEmails(
      db,
      actor.id,
      to.map((p) => ({
        kind: "helpRequest" as const,
        userId: p.id,
        toEmail: p.email,
        ref: m?.id ?? null,
        data: {
          requestId: id,
          sender: r.name || r.email,
          place: r.place || "the site",
          message: body.slice(0, 1000),
        },
      })),
    );
  }
  return {
    ok: true,
    message: fromAsker ? "Sent." : "Reply sent. They will get it by email and in their notifications.",
  };
}

export async function closeRequest(db: Database, actor: { id: string }, id: string) {
  const r = await requestById(db, id);
  if (!r) return { ok: false, message: "That request could not be found." };
  await db
    .update(helpRequests)
    .set({ status: "closed", closedAt: new Date(), updatedAt: new Date() })
    .where(eq(helpRequests.id, id));
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: "person",
    action: "help.close",
    target: r.email,
    details: { requestId: id },
  });
  return { ok: true, message: "Closed." };
}

/** A person's own requests, newest first. */
export async function myRequests(db: Database, userId: string) {
  const rows = await db
    .select()
    .from(helpRequests)
    .where(eq(helpRequests.userId, userId))
    .orderBy(desc(helpRequests.updatedAt))
    .limit(50);
  if (rows.length === 0) return [];
  // Each question's first line, and the latest reply from someone else, for the Help page's list.
  const messages = await db
    .select({
      requestId: helpRequestMessages.requestId,
      authorId: helpRequestMessages.authorId,
      body: helpRequestMessages.body,
      at: helpRequestMessages.createdAt,
      name: user.name,
    })
    .from(helpRequestMessages)
    .leftJoin(user, eq(user.id, helpRequestMessages.authorId))
    .where(
      inArray(
        helpRequestMessages.requestId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(helpRequestMessages.createdAt));
  const firstLine = (s: string) => (s.split("\n").find((l) => l.trim()) ?? "").trim().slice(0, 140);
  return rows.map((r) => {
    const mine = messages.filter((m) => m.requestId === r.id);
    const reply = mine.filter((m) => m.authorId !== userId).at(-1);
    return {
      id: r.id,
      question: firstLine(mine.find((m) => m.authorId === userId)?.body ?? ""),
      place: r.placeLabel,
      status: r.status,
      askedAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      reply: reply ? { name: reply.name ?? "", text: firstLine(reply.body) } : null,
    };
  });
}

/** The requests someone may answer, newest first, with the first line of each question. */
export async function requestsToAnswer(
  db: Database,
  who: Who,
  status: "new" | "answered" | "closed",
  siteName?: string,
) {
  const rows = await db
    .select({ r: helpRequests, name: user.name, email: user.email })
    .from(helpRequests)
    .innerJoin(user, eq(user.id, helpRequests.userId))
    .where(eq(helpRequests.status, status))
    .orderBy(desc(helpRequests.updatedAt))
    .limit(200);
  const out = [];
  for (const x of rows) {
    if (!(await canAnswer(db, who, x.r.userId, siteName))) continue;
    const [first] = await db
      .select({ body: helpRequestMessages.body })
      .from(helpRequestMessages)
      .where(and(eq(helpRequestMessages.requestId, x.r.id), eq(helpRequestMessages.authorId, x.r.userId)))
      .orderBy(asc(helpRequestMessages.createdAt))
      .limit(1);
    out.push({
      id: x.r.id,
      name: x.name || x.email,
      place: x.r.placeLabel,
      question: (first?.body ?? "").slice(0, 140),
      // The question in full, for the list's panel.
      asked: first?.body ?? "",
      email: x.email,
      createdAt: x.r.createdAt.toISOString(),
      updatedAt: x.r.updatedAt.toISOString(),
    });
  }
  return out;
}
