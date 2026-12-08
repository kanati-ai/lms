import { and, desc, eq, gt, lt, ne, or, sql } from "drizzle-orm";
import { describeDevice } from "~/config/device";
import type { Actor } from "~/config/store.server";
import { auditEvents, session as sessions, user, verification } from "~/db/schema";
import { endClaudeConnections } from "~/server/claude-connect.server";
import type { Database } from "~/server/db";
import { type Access, refuseOutranked } from "~/server/people.server";

/** Where people are signed in, and signing them out (docs/features/sign-in-and-sessions.md). */

export type Device = {
  id: string;
  device: string;
  signedInAt: string;
  lastActive: string;
  current: boolean;
};

/** A person's sessions that have not run out, most recently active first. */
export async function signedInDevices(
  db: Database,
  userId: string,
  currentId: string | null = null,
  now = new Date(),
): Promise<Device[]> {
  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
    .orderBy(desc(sessions.updatedAt));
  return rows.map((s) => ({
    id: s.id,
    device: describeDevice(s.userAgent) || "Unknown device",
    signedInAt: s.createdAt.toISOString(),
    lastActive: s.updatedAt.toISOString(),
    current: s.id === currentId,
  }));
}

async function audit(db: Database, actor: Actor, action: string, target: string, details: object) {
  await db.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
}

async function nameOf(db: Database, userId: string) {
  const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  return u?.name ?? "";
}

/** Ends one of a person's sessions. */
export async function signOutDevice(
  db: Database,
  actor: Actor,
  access: Access | "self",
  userId: string,
  sessionId: string,
) {
  const outranked = await refuseOutranked(db, actor, access, userId);
  if (outranked) return { ok: false as const, message: outranked };
  const gone = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
    .returning({ id: sessions.id });
  if (gone.length === 0) return { ok: false as const, message: "That device was already signed out." };
  await audit(db, actor, "session.sign-out", await nameOf(db, userId), { userId, sessions: 1 });
  return { ok: true as const, message: "That device has been signed out." };
}

const devices = (n: number) => (n === 1 ? "1 device" : `${n} devices`);
/** The end of a sign-out message, when Claude connections ended with it. */
const claudeToo = (n: number, whose: "Your" | "Their" | null) =>
  n === 0
    ? ""
    : n === 1
      ? ` ${whose ? `${whose} Claude connection has` : "1 Claude connection has"} ended too.`
      : ` ${n} Claude connections have ended too.`;

/**
 * Ends all of a person's sessions, or all but the one given (their own current one), and every Claude connection
 * they have, which is another place they are signed in (security review M12).
 */
export async function signOutAllDevices(
  db: Database,
  actor: Actor,
  access: Access | "self",
  userId: string,
  keepId: string | null = null,
) {
  const outranked = await refuseOutranked(db, actor, access, userId);
  if (outranked) return { ok: false as const, message: outranked };
  const { gone, claude } = await db.transaction(async (tx) => {
    const gone = await tx
      .delete(sessions)
      .where(and(eq(sessions.userId, userId), keepId ? ne(sessions.id, keepId) : undefined))
      .returning({ id: sessions.id });
    const claude = await endClaudeConnections(tx, actor, { userIds: [userId] }, "signed-out");
    return { gone, claude };
  });
  if (gone.length > 0)
    await audit(db, actor, "session.sign-out-all", await nameOf(db, userId), {
      userId,
      sessions: gone.length,
    });
  const ended = claudeToo(claude, access === "self" ? "Your" : "Their");
  return {
    ok: true as const,
    message:
      gone.length === 0 && claude === 0
        ? "There was nothing to sign out."
        : gone.length === 0
          ? `There were no ${keepId ? "other " : ""}devices to sign out.${ended}`
          : keepId
            ? `Signed out of ${gone.length === 1 ? "1 other device" : `${gone.length} other devices`}.${ended}`
            : `Signed out everywhere (${devices(gone.length)}).${ended}`,
  };
}

/** Ends every session on the site except the one given (the administrator's own), and everyone else's Claude connections. */
export async function signOutEveryone(db: Database, actor: Actor, keepId: string) {
  const { gone, claude } = await db.transaction(async (tx) => {
    const gone = await tx.delete(sessions).where(ne(sessions.id, keepId)).returning({ id: sessions.id });
    const claude = actor.id
      ? await endClaudeConnections(tx, actor, { allExcept: actor.id }, "signed-out")
      : 0;
    return { gone, claude };
  });
  await audit(db, actor, "session.sign-out-everyone", "Everyone", { sessions: gone.length, claude });
  return {
    ok: true as const,
    message: `Everyone else has been signed out (${devices(gone.length)}).${claudeToo(claude, null)}`,
  };
}

/** How many people are signed in now, and on how many devices. */
export async function signedInNow(db: Database, now = new Date()) {
  const [r] = await db
    .select({
      people: sql<number>`count(distinct ${sessions.userId})::int`,
      devices: sql<number>`count(*)::int`,
    })
    .from(sessions)
    .where(gt(sessions.expiresAt, now));
  return { people: r?.people ?? 0, devices: r?.devices ?? 0 };
}

/** The site's session limits (Sign-in and sessions), as the clear-out needs them. */
export type SessionLimits = {
  learnerDays: number;
  staffHours: number;
  learnerIdleMinutes: number | null;
  staffIdleMinutes: number | null;
};

/**
 * Clears away sessions that can no longer be used, and sign-in links and codes that have expired, so they do not
 * build up (security review M12). A session goes once it is past the library's own expiry, older than the longer of
 * the two "stay signed in" limits, or idle longer than the longer of the two idle limits (when both are set). The
 * longer limits are used because a session that reaches either one is refused when next used whoever it belongs to,
 * so nothing still usable is removed. Claude connections are kept: they last until unused for 90 days.
 */
export async function pruneSessions(db: Database, limits: SessionLimits, now = new Date()) {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const days = Math.max(limits.learnerDays, limits.staffHours / 24);
  const idle =
    limits.learnerIdleMinutes === null || limits.staffIdleMinutes === null
      ? null
      : Math.max(limits.learnerIdleMinutes, limits.staffIdleMinutes);
  const gone = await db
    .delete(sessions)
    .where(
      or(
        lt(sessions.expiresAt, now),
        lt(sessions.createdAt, ago(days * 86_400_000)),
        idle === null ? undefined : lt(sessions.updatedAt, ago(idle * 60_000)),
      ),
    )
    .returning({ id: sessions.id });
  const links = await db
    .delete(verification)
    .where(lt(verification.expiresAt, now))
    .returning({ id: verification.id });
  return { sessions: gone.length, links: links.length };
}
