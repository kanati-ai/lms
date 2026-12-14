import { eq } from "drizzle-orm";
import { userTypeOf } from "~/config/permissions";
import { type Actor, loadSettings } from "~/config/store.server";
import { auditEvents, user, viewingAs } from "~/db/schema";
import type { Database } from "~/server/db";
import { forget, remember, scopeOf } from "~/server/request-cache";

/**
 * View as learner (docs/features/admin-completion.md, section 1). The view belongs to the administrator's
 * signed-in session; while it lasts, the learner side shows that learner, and nothing can be changed.
 */

export const VIEW_MINUTES = 30;

/** Starts viewing as a learner. Refused for staff, for oneself and without the right to manage people. */
export async function startViewAs(
  db: Database,
  actor: Actor & { id: string },
  sessionId: string,
  userId: string,
  siteName?: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (userId === actor.id) return { ok: false, message: "You cannot view the site as yourself." };
  const [person] = await db
    .select({ id: user.id, name: user.name, role: user.role, banned: user.banned })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (!person) return { ok: false, message: "That person could not be found." };
  const custom = (await loadSettings(db, siteName)).userTypes.custom;
  if (person.role === "group-manager" || userTypeOf(person.role, custom).permissions.length > 0)
    return { ok: false, message: `${person.name} is staff, so the site cannot be viewed as them.` };
  const expiresAt = new Date(Date.now() + VIEW_MINUTES * 60_000);
  await db
    .insert(viewingAs)
    .values({ sessionId, adminId: actor.id, userId, expiresAt })
    .onConflictDoUpdate({
      target: viewingAs.sessionId,
      set: { userId, adminId: actor.id, startedAt: new Date(), expiresAt },
    });
  forget("view:");
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "person.view-as",
    target: person.name,
    details: { userId },
  });
  return { ok: true };
}

/** Ends a view, recording why. */
export async function endViewAs(db: Database, sessionId: string, reason: "back" | "admin" | "expired") {
  const [v] = await db.delete(viewingAs).where(eq(viewingAs.sessionId, sessionId)).returning();
  forget("view:");
  if (!v) return;
  const [person] = await db.select({ name: user.name }).from(user).where(eq(user.id, v.userId)).limit(1);
  await db.insert(auditEvents).values({
    actorId: v.adminId,
    actorKind: "person",
    action: "person.view-as.end",
    target: person?.name ?? "A person no longer on the site",
    details: { userId: v.userId, reason, minutes: Math.round((Date.now() - v.startedAt.getTime()) / 60_000) },
  });
}

/** The view for a session, if any and still running. */
export async function viewFor(db: Database, sessionId: string) {
  return remember(`view:${scopeOf(db)}:${sessionId}`, () => readView(db, sessionId));
}

async function readView(db: Database, sessionId: string) {
  const [v] = await db.select().from(viewingAs).where(eq(viewingAs.sessionId, sessionId)).limit(1);
  if (!v) return null;
  if (v.expiresAt.getTime() < Date.now()) {
    await endViewAs(db, sessionId, "expired");
    return null;
  }
  const [person] = await db
    .select({ id: user.id, email: user.email, name: user.name, role: user.role })
    .from(user)
    .where(eq(user.id, v.userId))
    .limit(1);
  return person ? { person, adminId: v.adminId } : null;
}
