import { and, count, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import { account, sessionChecks } from "~/db/schema";
import type { Database } from "~/server/db";
import { ssoConnectionState, ssoPeople } from "./schema";

/**
 * What the site records about each connection as it is used (decision 44): who has signed in through it, its last
 * test, and whether its login service is refusing the site's details (for Actions).
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

async function upsertState(
  db: Db,
  connectionId: string,
  set: Partial<typeof ssoConnectionState.$inferInsert>,
) {
  await db
    .insert(ssoConnectionState)
    .values({ connectionId, ...set, updatedAt: new Date() })
    .onConflictDoUpdate({ target: ssoConnectionState.connectionId, set: { ...set, updatedAt: new Date() } });
}

/** A sign-in through a connection worked: recorded against the person and the connection, and a refusal clears. */
export async function noteSignIn(
  db: Db,
  input: { connectionId: string; userId: string; sessionId: string; trustTwoStep: boolean },
  now = new Date(),
) {
  await db
    .insert(ssoPeople)
    .values({ connectionId: input.connectionId, userId: input.userId, firstAt: now, lastAt: now })
    .onConflictDoUpdate({
      target: [ssoPeople.connectionId, ssoPeople.userId],
      set: { lastAt: now, signIns: sql`${ssoPeople.signIns} + 1` },
    });
  await upsertState(db, input.connectionId, { lastSignInAt: now, refusedSince: null });
  // The organisation's own two-step check stands in for the site's code, when the connection is set to trust it.
  if (input.trustTwoStep)
    await db
      .insert(sessionChecks)
      .values({ sessionId: input.sessionId, passedAt: now })
      .onConflictDoUpdate({ target: sessionChecks.sessionId, set: { passedAt: now } });
  // The login service's tokens aren't used after sign-in, so none are kept.
  await db
    .update(account)
    .set({ accessToken: null, refreshToken: null, idToken: null })
    .where(and(eq(account.userId, input.userId), eq(account.providerId, input.connectionId)));
}

/** The login service refused the site's details: Actions shows it from the first time until a sign-in works. */
export async function noteRefused(db: Db, connectionId: string, now = new Date()) {
  const [s] = await db
    .select({ since: ssoConnectionState.refusedSince })
    .from(ssoConnectionState)
    .where(eq(ssoConnectionState.connectionId, connectionId))
    .limit(1);
  if (!s?.since) await upsertState(db, connectionId, { refusedSince: now });
}

/** A test's result, in plain words. A test that worked clears a refusal too. */
export async function noteTest(db: Db, connectionId: string, ok: boolean, words: string, now = new Date()) {
  await upsertState(db, connectionId, {
    lastTestAt: now,
    lastTestOk: ok,
    lastTestWords: words,
    ...(ok ? { refusedSince: null } : {}),
  });
}

export type ConnectionState = typeof ssoConnectionState.$inferSelect & {
  people: number;
  lastAt: Date | null;
};

/** Each connection's state and how many people have signed in through it, by connection id. */
export async function connectionStates(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, ConnectionState>> {
  const out = new Map<string, ConnectionState>();
  if (ids.length === 0) return out;
  const states = await db
    .select()
    .from(ssoConnectionState)
    .where(inArray(ssoConnectionState.connectionId, [...ids]));
  const people = await db
    .select({ id: ssoPeople.connectionId, n: count(), last: max(ssoPeople.lastAt) })
    .from(ssoPeople)
    .where(inArray(ssoPeople.connectionId, [...ids]))
    .groupBy(ssoPeople.connectionId);
  for (const id of ids) {
    const s = states.find((x) => x.connectionId === id);
    const p = people.find((x) => x.id === id);
    out.set(id, {
      connectionId: id,
      lastTestAt: s?.lastTestAt ?? null,
      lastTestOk: s?.lastTestOk ?? null,
      lastTestWords: s?.lastTestWords ?? null,
      refusedSince: s?.refusedSince ?? null,
      lastSignInAt: s?.lastSignInAt ?? null,
      updatedAt: s?.updatedAt ?? new Date(0),
      people: Number(p?.n ?? 0),
      lastAt: p?.last ?? null,
    });
  }
  return out;
}

/** Connections whose login service is refusing the site's details. */
export const refusedConnections = (db: Db) =>
  db.select().from(ssoConnectionState).where(isNotNull(ssoConnectionState.refusedSince));

/** What a person's data download holds about their single sign-on: each connection and when they used it. */
export const peopleRows = (db: Db, userId: string) =>
  db.select().from(ssoPeople).where(eq(ssoPeople.userId, userId));

/** Removes a deleted person's record of using connections. */
export const erasePeople = (db: Db, userId: string) =>
  db.delete(ssoPeople).where(eq(ssoPeople.userId, userId));

/** Forgets the state of connections no longer in the settings. */
export async function removeUnusedState(db: Db, keep: readonly string[]) {
  const rows = await db.select({ id: ssoConnectionState.connectionId }).from(ssoConnectionState);
  const gone = rows.map((r) => r.id).filter((id) => !keep.includes(id));
  if (gone.length) await db.delete(ssoConnectionState).where(inArray(ssoConnectionState.connectionId, gone));
}
