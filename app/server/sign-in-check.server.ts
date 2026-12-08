import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { SecurityNotice } from "~/config/notifications";
import { type CustomType, userTypeOf } from "~/config/permissions";
import type { Actor } from "~/config/store.server";
import { auditEvents, sessionChecks, session as sessions, signInChecks, user } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { queueSecurityNotice } from "~/server/email-queue.server";
import { matchingStep, newSecret } from "~/server/totp";

/**
 * The second sign-in check (decision 0034; docs/features/sign-in-and-sessions.md): after the emailed link, people
 * of the user types chosen in Settings, and always those with administration rights, enter a code from an
 * authenticator app (or use a passkey, app/server/passkeys.server.ts) before they can reach anything.
 */

export const MAX_WRONG = 5;
export const BACKUP_COUNT = 10;
const BACKUP_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Characters in a backup code: 16 from 31 is about 79 bits, beyond guessing even with a copy of the database. */
const BACKUP_LENGTH = 16;
/**
 * Backup codes are kept as PBKDF2-SHA-256 hashes, each with its own random salt (ASVS 4.0.3 V2.6.2, V2.6.3).
 * 100,000 rounds is the most every host's Web Crypto allows.
 */
const BACKUP_ROUNDS = 100_000;
const BACKUP_FORM = "pbkdf2-sha256";

/**
 * Whether a user type has administration rights: any permission, or managing groups' people. Such types always pass
 * the check after the emailed link, whatever is switched in Settings (ASVS 4.0.3 V4.3.1).
 */
export const hasAdminRights = (role: string | null | undefined, custom: readonly CustomType[]) =>
  role === "group-manager" || userTypeOf(role, custom).permissions.length > 0;

/** Whether a user type is asked for the check on this site: always with administration rights, else if chosen. */
export const checkNeeded = (
  role: string | null | undefined,
  types: string[],
  custom: readonly CustomType[] = [],
) => hasAdminRights(role, custom) || types.includes(role ?? "learner");

export type CheckStage = "passed" | "set-up" | "code";

/** Where this sign-in stands: passed, or still to set up the app, or still to enter a code. */
export async function checkStage(db: Database, sessionId: string, userId: string): Promise<CheckStage> {
  const [s] = await db
    .select({ passedAt: sessionChecks.passedAt })
    .from(sessionChecks)
    .where(eq(sessionChecks.sessionId, sessionId));
  if (s?.passedAt) return "passed";
  const [c] = await db
    .select({ confirmedAt: signInChecks.confirmedAt })
    .from(signInChecks)
    .where(eq(signInChecks.userId, userId));
  return c?.confirmedAt ? "code" : "set-up";
}

/** The key to show while someone sets up their app: the same one on every visit until it is confirmed. */
export async function setUpKey(db: Database, siteSecret: string, userId: string): Promise<string | null> {
  const [c] = await db.select().from(signInChecks).where(eq(signInChecks.userId, userId));
  if (c?.confirmedAt) return null;
  if (c) {
    const key = await decryptText(siteSecret, c.secret, "sign-in-check");
    if (key) return key;
  }
  const key = newSecret();
  const secret = await encryptText(siteSecret, key, "sign-in-check");
  await db
    .insert(signInChecks)
    .values({ userId, secret })
    .onConflictDoUpdate({
      target: signInChecks.userId,
      set: { secret, backupCodes: [], lastStep: null },
      // Never over a confirmed app (two set-up pages opening at once).
      setWhere: isNull(signInChecks.confirmedAt),
    });
  return key;
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function sha256Hex(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function pbkdf2(code: string, salt: Uint8Array<ArrayBuffer>, rounds: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, [
    "deriveBits",
  ]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256),
  );
}

/** A backup code kept as "pbkdf2-sha256$rounds$salt$hash", with a salt of its own. */
async function keepBackup(code: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${BACKUP_FORM}$${BACKUP_ROUNDS}$${toB64(salt)}$${toB64(await pbkdf2(code, salt, BACKUP_ROUNDS))}`;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return d === 0;
};

/** Codes kept before backup codes had salts: a plain SHA-256, replaced at the person's next sign-in. */
const isOldForm = (kept: string) => /^[0-9a-f]{64}$/.test(kept);

/** Which kept entry a typed backup code matches, if any. */
async function matchingBackup(typed: string, kept: string[]): Promise<string | null> {
  const code = tidyBackup(typed);
  if (!/^[0-9A-Z]{8,32}$/.test(code)) return null;
  let found: string | null = null;
  for (const k of kept) {
    if (isOldForm(k)) {
      if ((await sha256Hex(code)) === k) found ??= k;
      continue;
    }
    const [form, rounds, salt, hash] = k.split("$");
    if (form !== BACKUP_FORM || !rounds || !salt || !hash) continue;
    if (sameBytes(await pbkdf2(code, fromB64(salt), Number(rounds)), fromB64(hash))) found ??= k;
  }
  return found;
}

/** A backup code as typed: capitals, no spaces or dashes. */
export const tidyBackup = (code: string) => code.toUpperCase().replace(/[\s-]/g, "");

/** New backup codes, as shown once (XXXX-XXXX-XXXX-XXXX), and their salted hashes to keep. */
export async function newBackupCodes(): Promise<{ shown: string[]; kept: string[] }> {
  const shown: string[] = [];
  for (let i = 0; i < BACKUP_COUNT; i++) {
    // Rejection sampling, so every character is equally likely.
    let chars = "";
    while (chars.length < BACKUP_LENGTH) {
      for (const b of crypto.getRandomValues(new Uint8Array(BACKUP_LENGTH))) {
        if (b < 248 && chars.length < BACKUP_LENGTH) chars += BACKUP_ALPHABET[b % BACKUP_ALPHABET.length];
      }
    }
    shown.push((chars.match(/.{4}/g) ?? []).join("-"));
  }
  return { shown, kept: await Promise.all(shown.map((c) => keepBackup(tidyBackup(c)))) };
}

export type CheckResult =
  | { ok: true; backupCodes?: string[]; backupLeft?: number }
  | { ok: false; message: string; ended: boolean };

type Attempt = { userId: string; sessionId: string; code: string; at?: Date };

/** Marks this sign-in as having passed the check; passing it is also fresh proof of who they are. */
export async function passed(db: Database, sessionId: string, at: Date = new Date()) {
  await db
    .insert(sessionChecks)
    .values({ sessionId, passedAt: at, provedAt: at })
    .onConflictDoUpdate({ target: sessionChecks.sessionId, set: { passedAt: at, provedAt: at } });
}

/** Sends the person a security notice about their sign-in details (ASVS 4.0.3 V2.2.3, V2.5.5). */
export async function tellPerson(
  db: Database,
  actorId: string | null,
  userId: string,
  notice: SecurityNotice,
  details: Record<string, string> = {},
) {
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  if (u) await queueSecurityNotice(db, actorId, { notice, userId, toEmail: u.email, details });
}

/**
 * A wrong code: counted against this sign-in, which ends at the fifth. `why` says why the code was refused, in place
 * of "That code isn't right", so the person reads one message, never two.
 */
async function wrong(
  db: Database,
  userId: string,
  sessionId: string,
  why = "That code isn't right. Check the code in your app and try again",
): Promise<CheckResult> {
  const [row] = await db
    .insert(sessionChecks)
    .values({ sessionId, failures: 1 })
    .onConflictDoUpdate({
      target: sessionChecks.sessionId,
      set: { failures: sql`${sessionChecks.failures} + 1` },
    })
    .returning({ failures: sessionChecks.failures });
  const failures = row?.failures ?? MAX_WRONG;
  if (failures < MAX_WRONG) {
    const left = MAX_WRONG - failures;
    return {
      ok: false,
      ended: false,
      message: `${why} (${left} ${left === 1 ? "try" : "tries"} left).`,
    };
  }
  await db.delete(sessions).where(eq(sessions.id, sessionId));
  await db.insert(auditEvents).values({
    actorId: userId,
    actorKind: "person",
    action: "sign-in-check.too-many-wrong",
    target: userId,
    details: { userId, tries: failures },
  });
  return {
    ok: false,
    ended: true,
    message: "Too many wrong codes, so this sign-in has ended. Ask for a new sign-in link to try again.",
  };
}

/** The first right code from a newly set-up app: confirms it, passes this sign-in and returns backup codes. */
export async function confirmSetUp(db: Database, siteSecret: string, a: Attempt): Promise<CheckResult> {
  const at = a.at ?? new Date();
  const [c] = await db.select().from(signInChecks).where(eq(signInChecks.userId, a.userId));
  const key = c && !c.confirmedAt ? await decryptText(siteSecret, c.secret, "sign-in-check") : null;
  if (!key) return { ok: false, ended: false, message: "Start setting up your app again from this page." };
  const step = await matchingStep(key, a.code, at);
  if (step === null) return wrong(db, a.userId, a.sessionId);
  const codes = await newBackupCodes();
  // One step: only the first of two confirmations sent at once finds the app still unconfirmed (ASVS 4.0.3 V11.1.6).
  const claimed = await db
    .update(signInChecks)
    .set({ confirmedAt: at, lastStep: step, backupCodes: codes.kept })
    .where(and(eq(signInChecks.userId, a.userId), isNull(signInChecks.confirmedAt)))
    .returning({ userId: signInChecks.userId });
  if (claimed.length === 0)
    return { ok: false, ended: false, message: "Your app is already set up. Enter a code from it." };
  await passed(db, a.sessionId, at);
  await db.insert(auditEvents).values({
    actorId: a.userId,
    actorKind: "person",
    action: "sign-in-check.set-up",
    target: a.userId,
    details: { userId: a.userId },
  });
  await tellPerson(db, a.userId, a.userId, "checkSetUp");
  return { ok: true, backupCodes: codes.shown };
}

/**
 * A code from the app, or a backup code. Each is taken in one database step, so a code sent twice at once passes
 * only one sign-in (ASVS 4.0.3 V11.1.6). A code that was right but already used is refused, recorded and the person
 * told (V2.8.5). With `passSession` false the code only proves who they are (app/server/fresh-proof.server.ts).
 */
export async function checkCode(
  db: Database,
  siteSecret: string,
  a: Attempt,
  o: { passSession?: boolean } = {},
): Promise<CheckResult> {
  const at = a.at ?? new Date();
  const pass = o.passSession ?? true;
  const [c] = await db.select().from(signInChecks).where(eq(signInChecks.userId, a.userId));
  if (!c?.confirmedAt) return { ok: false, ended: false, message: "Set up your app first." };
  const typed = a.code.trim();
  let backupCodes: string[] | undefined;
  if (/^\d{6}$/.test(typed.replace(/\s/g, ""))) {
    const key = await decryptText(siteSecret, c.secret, "sign-in-check");
    const step = key ? await matchingStep(key, typed, at) : null;
    if (step === null) return wrong(db, a.userId, a.sessionId);
    const taken = await db
      .update(signInChecks)
      .set({ lastStep: step })
      .where(
        and(
          eq(signInChecks.userId, a.userId),
          or(isNull(signInChecks.lastStep), lt(signInChecks.lastStep, step)),
        ),
      )
      .returning({ userId: signInChecks.userId });
    if (taken.length === 0) {
      await db.insert(auditEvents).values({
        actorId: a.userId,
        actorKind: "person",
        action: "sign-in-check.code-reused",
        target: a.userId,
        details: { userId: a.userId },
      });
      await tellPerson(db, a.userId, a.userId, "codeReused");
      return wrong(
        db,
        a.userId,
        a.sessionId,
        "That code has already been used. Wait for the next code in your app, then type that",
      );
    }
    // Backup codes kept the old way are replaced now, and the new ones shown once.
    if (pass && c.backupCodes.some(isOldForm)) {
      const codes = await newBackupCodes();
      await db.update(signInChecks).set({ backupCodes: codes.kept }).where(eq(signInChecks.userId, a.userId));
      backupCodes = codes.shown;
    }
  } else {
    const entry = await matchingBackup(typed, c.backupCodes);
    if (!entry) return wrong(db, a.userId, a.sessionId);
    const taken = await db
      .update(signInChecks)
      .set({ backupCodes: sql`${signInChecks.backupCodes} - ${entry}::text` })
      .where(and(eq(signInChecks.userId, a.userId), sql`${signInChecks.backupCodes} ? ${entry}::text`))
      .returning({ left: signInChecks.backupCodes });
    if (taken.length === 0) return wrong(db, a.userId, a.sessionId);
    const left = taken[0]?.left.length ?? 0;
    await db.insert(auditEvents).values({
      actorId: a.userId,
      actorKind: "person",
      action: "sign-in-check.backup-code",
      target: a.userId,
      details: { userId: a.userId, left },
    });
    await tellPerson(db, a.userId, a.userId, "backupCodeUsed", { left: String(left) });
    if (pass) await passed(db, a.sessionId, at);
    else await proved(db, a.sessionId, at);
    return { ok: true, backupLeft: left };
  }
  if (pass) await passed(db, a.sessionId, at);
  else await proved(db, a.sessionId, at);
  return backupCodes ? { ok: true, backupCodes } : { ok: true };
}

/** Records fresh proof of who someone is in this sign-in, without passing anything else. */
export async function proved(db: Database, sessionId: string, at: Date = new Date()) {
  await db
    .insert(sessionChecks)
    .values({ sessionId, provedAt: at })
    .onConflictDoUpdate({ target: sessionChecks.sessionId, set: { provedAt: at } });
}

/** Whether someone has set up an app (shown on their page in People). */
export async function hasCheck(db: Database, userId: string): Promise<boolean> {
  const [c] = await db
    .select({ confirmedAt: signInChecks.confirmedAt })
    .from(signInChecks)
    .where(eq(signInChecks.userId, userId));
  return Boolean(c?.confirmedAt);
}

/** Removes someone's app set-up and backup codes (a lost phone): they set up again at their next sign-in. */
export async function resetCheck(
  db: Database,
  actor: Actor,
  person: { id: string; name: string },
): Promise<boolean> {
  const gone = await db
    .delete(signInChecks)
    .where(eq(signInChecks.userId, person.id))
    .returning({ userId: signInChecks.userId });
  if (gone.length === 0) return false;
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "sign-in-check.reset",
    target: person.name,
    details: { userId: person.id },
  });
  // The person is told, so a reset they did not ask for cannot go unnoticed (ASVS 4.0.3 V2.5.5).
  await tellPerson(db, actor.id, person.id, "checkReset");
  return true;
}
