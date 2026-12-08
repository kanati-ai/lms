import { and, eq, inArray, isNotNull, isNull, lt, ne, notExists, or, sql } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "~/db/auth-schema";
import { auditEvents, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { queueSecurityNotice } from "~/server/email-queue.server";

/**
 * After someone allows Claude's connection (decision 0015): an entry in the audit log, and a security notice to
 * them naming the app and where it went back to, so a connection they did not make cannot go unnoticed (security
 * review S6).
 */
export async function recordConnection(
  db: Database,
  person: { id: string; name: string; email: string },
  input: { app: string; returnsTo: string | null; clientId?: string; request?: string },
) {
  const returnsTo = input.returnsTo ?? "the address it gave";
  // Approving again (an app approved before, asked once more) starts the connection afresh: connected now, and
  // not used since, which is how "Last used" on Connect Claude reads it (usedAt).
  if (input.clientId) {
    const now = new Date();
    await db
      .update(oauthConsent)
      .set({ createdAt: now, updatedAt: now })
      .where(and(eq(oauthConsent.userId, person.id), eq(oauthConsent.clientId, input.clientId)));
  }
  await db.insert(auditEvents).values({
    actorId: person.id,
    actorKind: "person",
    action: "claude.connect",
    target: person.name,
    details: {
      userId: person.id,
      app: input.app,
      returnsTo,
      ...(input.request ? { request: input.request } : {}),
    },
  });
  await queueSecurityNotice(db, person.id, {
    notice: "claudeConnected",
    userId: person.id,
    toEmail: person.email,
    details: { app: input.app, returnsTo },
  });
}

/**
 * A fingerprint of one request to connect: the sign-in library signs each request it sends to the approval page,
 * so its signature tells one request from the next. Kept with the "Connected Claude" or "Refused a Claude
 * connection" entry, so a request answered once cannot be answered again (the browser's Back button would otherwise
 * offer it again).
 */
export async function requestFingerprint(query: URLSearchParams): Promise<string> {
  const signed = query.get("sig") ?? query.toString();
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(signed)));
  return Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * After someone refuses Claude's connection (Don't allow, or Back to Claude when they may not connect): an entry in
 * the audit log naming the app and where it would have gone back to, with the request's fingerprint, so the same
 * request cannot be allowed afterwards from the browser's Back button. No email is sent: nothing was connected.
 */
export async function recordRefusal(
  db: Database,
  person: { id: string; name: string },
  input: { app: string; returnsTo: string | null; request: string },
) {
  await db.insert(auditEvents).values({
    actorId: person.id,
    actorKind: "person",
    action: "claude.refuse",
    target: person.name,
    details: {
      userId: person.id,
      app: input.app,
      returnsTo: input.returnsTo ?? "the address it gave",
      request: input.request,
    },
  });
}

/** How this person has already answered this very request, if they have. */
export async function requestAnswered(
  db: Database,
  userId: string,
  fingerprint: string,
): Promise<"allowed" | "refused" | null> {
  const rows = await db
    .select({ action: auditEvents.action })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.actorId, userId),
        inArray(auditEvents.action, ["claude.connect", "claude.refuse"]),
        sql`${auditEvents.details}->>'request' = ${fingerprint}`,
      ),
    )
    .limit(2);
  if (rows.some((r) => r.action === "claude.connect")) return "allowed";
  return rows.length > 0 ? "refused" : null;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Apps register themselves before anyone approves them. One that registered more than a day ago and that nobody
 * approved is removed, so the list does not fill with apps that were refused or abandoned (security review S6).
 */
export async function pruneUnapprovedApps(db: Database, now = new Date()) {
  const unused = (table: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken) =>
    notExists(db.select({ x: table.clientId }).from(table).where(eq(table.clientId, oauthClient.clientId)));
  await db
    .delete(oauthClient)
    .where(
      and(
        lt(oauthClient.createdAt, new Date(now.getTime() - DAY)),
        unused(oauthConsent),
        unused(oauthRefreshToken),
        unused(oauthAccessToken),
      ),
    );
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Why a Claude connection ended, kept in the audit log entry. */
export type ConnectionEnd =
  | "disconnected"
  | "signed-out"
  | "email-changed"
  | "deactivated"
  | "type-changed"
  | "deleted";

/** Whose connections to end: some people (optionally one app of theirs), or everyone except one person. */
export type ConnectionScope = { userIds: string[]; clientId?: string } | { allExcept: string };

/**
 * Ends Claude connections (security review M12): the approval and every token, so Claude can do nothing more until
 * the person connects it again and approves it afresh. Used whenever a person's access ends or changes: Disconnect,
 * signing out everywhere, a new email address, deactivation, a new user type and deletion. Claude's access tokens are
 * signed and not stored, so one already handed out stays valid until it expires; the connection address refuses it
 * at once all the same, because it is only accepted while the approval exists (app/routes/mcp.ts). Each ended
 * connection is recorded in the audit log. Returns how many ended.
 */
export async function endClaudeConnections(
  db: Database | Tx,
  actor: Actor | null,
  scope: ConnectionScope,
  why: ConnectionEnd,
): Promise<number> {
  if ("userIds" in scope && scope.userIds.length === 0) return 0;
  const whose = (t: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken) =>
    "allExcept" in scope
      ? and(isNotNull(t.userId), ne(t.userId, scope.allExcept))
      : and(inArray(t.userId, scope.userIds), scope.clientId ? eq(t.clientId, scope.clientId) : undefined);
  await db.delete(oauthAccessToken).where(whose(oauthAccessToken));
  await db.delete(oauthRefreshToken).where(whose(oauthRefreshToken));
  const ended = await db
    .delete(oauthConsent)
    .where(whose(oauthConsent))
    .returning({ userId: oauthConsent.userId, clientId: oauthConsent.clientId });
  if (ended.length === 0) return 0;
  const userIds = [...new Set(ended.map((e) => e.userId ?? ""))];
  const clientIds = [...new Set(ended.map((e) => e.clientId))];
  const names = new Map(
    (await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, userIds))).map(
      (u) => [u.id, u.name],
    ),
  );
  const apps = new Map(
    (
      await db
        .select({ id: oauthClient.clientId, name: oauthClient.name })
        .from(oauthClient)
        .where(inArray(oauthClient.clientId, clientIds))
    ).map((c) => [c.id, c.name]),
  );
  await db.insert(auditEvents).values(
    ended.map((e) => ({
      actorId: actor?.id ?? null,
      actorKind: actor?.kind ?? "system",
      action: "claude.disconnect",
      target: names.get(e.userId ?? "") ?? "Someone",
      details: { userId: e.userId, app: apps.get(e.clientId) || "Claude", why },
    })),
  );
  return ended.length;
}

/** The longest a Claude connection's "last used" time may lag behind: it is written at most once a minute. */
const USE_EVERY_MS = 60_000;

/**
 * Notes that a connection has just been used, for "Last used" on Connect Claude. Claude's access tokens are signed
 * and not stored, so the use is noted on the approval itself: the first use at once, later ones at most once a
 * minute. The library gives an approval the same time for "created" and "updated" when it is made, so a later
 * "updated" time means the connection has been used (see usedAt).
 */
export async function noteConnectionUsed(db: Database, consentId: string, now = new Date()) {
  await db
    .update(oauthConsent)
    .set({ updatedAt: now })
    .where(
      and(
        eq(oauthConsent.id, consentId),
        or(
          isNull(oauthConsent.updatedAt),
          eq(oauthConsent.updatedAt, oauthConsent.createdAt),
          lt(oauthConsent.updatedAt, new Date(now.getTime() - USE_EVERY_MS)),
        ),
      ),
    );
}

/** When a connection was last used, or null when it has not been used since it was approved. */
export function usedAt(consent: { createdAt: Date | null; updatedAt: Date | null }): Date | null {
  if (!consent.updatedAt || !consent.createdAt) return null;
  return consent.updatedAt.getTime() > consent.createdAt.getTime() ? consent.updatedAt : null;
}
