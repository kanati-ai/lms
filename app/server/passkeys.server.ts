import { and, asc, eq } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, passkeys, verification } from "~/db/schema";
import type { Database } from "~/server/db";
import { tellPerson } from "~/server/sign-in-check.server";
import {
  ALGORITHMS,
  checkAssertion,
  credentialIdOf,
  Refused,
  readRegistration,
  toB64url,
} from "~/server/webauthn";

/**
 * Passkeys and security keys (ASVS 4.0.3 V2.3.2; docs/features/sign-in-and-sessions.md). Anyone may add one in
 * Account settings. It then signs them in on its own, without an emailed link, and passes the second sign-in check,
 * because the key itself checks it is them (a PIN, fingerprint or face) as well as being something they hold.
 * Each request carries a one-time challenge, kept for 5 minutes and used once.
 */

export const MOST_PASSKEYS = 10;
const CHALLENGE_MINUTES = 5;
const TIMEOUT_MS = CHALLENGE_MINUTES * 60_000;

/** What a challenge is for, and whose it is: a sign-in has nobody yet, the others belong to a sign-in. */
type Purpose = "register" | "sign-in" | "check" | "confirm";
type Bound = { purpose: Purpose; userId?: string; sessionId?: string };

export type Site = { baseURL: string; siteName: string };
const rpOf = (site: Site) => {
  const u = new URL(site.baseURL);
  return { rpId: u.hostname, origin: u.origin };
};

/** The user handle a key keeps for a person: their id, so a sign-in names them without an email address. */
const handleOf = (userId: string) => toB64url(new TextEncoder().encode(userId));

async function newChallenge(db: Database, bound: Bound): Promise<string> {
  const challenge = toB64url(crypto.getRandomValues(new Uint8Array(32)));
  await db.insert(verification).values({
    id: crypto.randomUUID(),
    identifier: `kanati-passkey:${challenge}`,
    value: JSON.stringify(bound),
    expiresAt: new Date(Date.now() + TIMEOUT_MS),
  });
  return challenge;
}

/** Takes a challenge once: the first answer to use it removes it, so a second is refused. */
async function takeChallenge(
  db: Database,
  credential: unknown,
): Promise<{ challenge: string; bound: Bound }> {
  const r = (credential as { response?: { clientDataJSON?: unknown } } | null)?.response;
  let challenge = "";
  try {
    const text = atob(
      String(r?.clientDataJSON ?? "")
        .replace(/-/g, "+")
        .replace(/_/g, "/"),
    );
    challenge = String((JSON.parse(text) as { challenge?: unknown }).challenge ?? "");
  } catch {
    throw new Refused("The browser's answer is not readable.");
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new Refused("The answer is not for this request.");
  const [row] = await db
    .delete(verification)
    .where(eq(verification.identifier, `kanati-passkey:${challenge}`))
    .returning();
  if (!row || row.expiresAt.getTime() < Date.now())
    throw new Refused("That request has expired or was already used. Try again.");
  return { challenge, bound: JSON.parse(row.value) as Bound };
}

const sameBinding = (a: Bound, b: Bound) =>
  a.purpose === b.purpose &&
  (a.userId ?? "") === (b.userId ?? "") &&
  (a.sessionId ?? "") === (b.sessionId ?? "");

/** A person's keys, oldest first. */
export async function listPasskeys(db: Database, userId: string) {
  return db
    .select({
      id: passkeys.id,
      name: passkeys.name,
      createdAt: passkeys.createdAt,
      lastUsedAt: passkeys.lastUsedAt,
    })
    .from(passkeys)
    .where(eq(passkeys.userId, userId))
    .orderBy(asc(passkeys.createdAt));
}

/** What the browser needs to make a new key for this site (PublicKeyCredentialCreationOptions, as JSON). */
export async function registrationOptions(
  db: Database,
  site: Site,
  person: { id: string; email: string; name: string },
  sessionId: string,
) {
  const existing = await db
    .select({ id: passkeys.credentialId })
    .from(passkeys)
    .where(eq(passkeys.userId, person.id));
  return {
    challenge: await newChallenge(db, { purpose: "register", userId: person.id, sessionId }),
    rp: { id: rpOf(site).rpId, name: site.siteName },
    user: { id: handleOf(person.id), name: person.email, displayName: person.name },
    pubKeyCredParams: ALGORITHMS.map((alg) => ({ type: "public-key", alg })),
    timeout: TIMEOUT_MS,
    attestation: "none",
    excludeCredentials: existing.map((c) => ({ type: "public-key", id: c.id })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  };
}

export type PasskeyResult = { ok: true; message: string } | { ok: false; message: string };

/** Keeps a new key once its answer checks out, and tells the person (ASVS 4.0.3 V2.5.5). */
export async function addPasskey(
  db: Database,
  site: Site,
  person: { id: string },
  sessionId: string,
  credential: unknown,
  name: string,
): Promise<PasskeyResult> {
  const label = name.trim().slice(0, 60) || "Passkey";
  try {
    const { challenge, bound } = await takeChallenge(db, credential);
    if (!sameBinding(bound, { purpose: "register", userId: person.id, sessionId }))
      throw new Refused("The answer is not for this request.");
    if ((await listPasskeys(db, person.id)).length >= MOST_PASSKEYS)
      throw new Refused(`You can keep ${MOST_PASSKEYS} passkeys. Remove one first.`);
    const key = await readRegistration(credential, { challenge, ...rpOf(site) });
    const added = await db
      .insert(passkeys)
      .values({ userId: person.id, name: label, ...key })
      .onConflictDoNothing()
      .returning({ id: passkeys.id });
    if (added.length === 0) throw new Refused("That key is already added.");
  } catch (e) {
    if (e instanceof Refused) return { ok: false, message: e.message };
    throw e;
  }
  await db.insert(auditEvents).values({
    actorId: person.id,
    actorKind: "person",
    action: "passkey.add",
    target: person.id,
    details: { userId: person.id, name: label },
  });
  await tellPerson(db, person.id, person.id, "passkeyAdded", { passkey: label });
  return { ok: true, message: `"${label}" is added. You can now sign in with it.` };
}

/** Removes one of a person's keys, and tells them. */
export async function removePasskey(
  db: Database,
  actor: Actor,
  userId: string,
  id: string,
): Promise<PasskeyResult> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, message: "That passkey could not be found." };
  const [gone] = await db
    .delete(passkeys)
    .where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
    .returning({ name: passkeys.name });
  if (!gone) return { ok: false, message: "That passkey was already removed." };
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "passkey.remove",
    target: userId,
    details: { userId, name: gone.name },
  });
  await tellPerson(db, actor.id, userId, "passkeyRemoved", { passkey: gone.name });
  return { ok: true, message: `"${gone.name}" is removed.` };
}

/**
 * What the browser needs to ask for a key (PublicKeyCredentialRequestOptions, as JSON). For a sign-in nobody is
 * known yet, so the browser offers the keys it holds for this site; otherwise only that person's keys.
 */
export async function requestOptions(db: Database, site: Site, bound: Bound) {
  const allow = bound.userId
    ? (
        await db.select({ id: passkeys.credentialId }).from(passkeys).where(eq(passkeys.userId, bound.userId))
      ).map((c) => ({ type: "public-key", id: c.id }))
    : [];
  return {
    challenge: await newChallenge(db, bound),
    rpId: rpOf(site).rpId,
    timeout: TIMEOUT_MS,
    userVerification: "required",
    allowCredentials: allow,
  };
}

/** Whether someone has any keys, so the pages offer them. */
export async function hasPasskey(db: Database, userId: string) {
  return (
    (await db.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.userId, userId)).limit(1)).length >
    0
  );
}

/**
 * Checks a key's answer to a request made by `requestOptions` with the same purpose and sign-in. Returns whose key
 * it is. The counter is moved on in the same step that checks it, so one answer cannot be used twice at once.
 */
export async function checkPasskey(
  db: Database,
  site: Site,
  bound: Bound,
  credential: unknown,
): Promise<{ ok: true; userId: string } | { ok: false; message: string }> {
  try {
    const { challenge, bound: kept } = await takeChallenge(db, credential);
    if (!sameBinding(kept, bound)) throw new Refused("The answer is not for this request.");
    const id = credentialIdOf(credential);
    const [key] = await db.select().from(passkeys).where(eq(passkeys.credentialId, id)).limit(1);
    if (!key || (bound.userId && key.userId !== bound.userId))
      throw new Refused("That passkey isn't set up for this site. Sign in with an emailed link instead.");
    const counter = await checkAssertion(
      credential,
      { challenge, ...rpOf(site) },
      { publicKey: key.publicKey, counter: key.counter, userHandle: handleOf(key.userId) },
    );
    const moved = await db
      .update(passkeys)
      .set({ counter, lastUsedAt: new Date() })
      .where(and(eq(passkeys.id, key.id), eq(passkeys.counter, key.counter)))
      .returning({ id: passkeys.id });
    if (moved.length === 0) throw new Refused("That passkey was just used. Try again.");
    return { ok: true, userId: key.userId };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, message: e.message };
    throw e;
  }
}
