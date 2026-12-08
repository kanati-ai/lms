import { isEmailAddress } from "~/config/email-address";
import { safeNext } from "~/config/next";
import type { LogKind } from "~/config/notifications";
import { auditEvents, selfSignups, user } from "~/db/schema";
import { emitAddonEvent } from "~/server/addons/events.server";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { emailIs, reindexPeople, sealedPerson } from "~/server/people-store.server";
import type { AppServices } from "~/server/services";

/**
 * Making a person when someone outside the site sends them (decision 42): a purchase, or later another system
 * referring someone. One step shared by every such way in, so each finds an existing person by their email
 * address (nobody is made twice) or makes a learner account, and reaches them only through an emailed sign-in
 * link: whoever triggered the step never gets a way into the account themselves.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type Person = {
  userId: string;
  email: string;
  name: string;
  /** True when this step made the account. */
  created: boolean;
  /** Deactivated: they get no sign-in link. */
  banned: boolean;
};

/** The longest name the welcome page accepts (app/routes/welcome.tsx). */
const NAME_MAX = 80;

/**
 * A name given from outside, made fit for an account: no control characters, single spaces and at most 80
 * characters; empty when there is nothing left.
 */
export function givenName(value: string | null | undefined): string {
  const clean = String(value ?? "")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is removed
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(0, NAME_MAX).trim();
}

/**
 * The person with this email address, matched without regard to case, or a new learner account made for it. A new
 * account gives its name and accepts the terms at its first sign-in, as anyone who signs themselves up does. Safe to
 * call from several places at once: the address is unique, so a second call finds the first one's account.
 *
 * `reason` says in the audit log why the account was made ("a purchase of Leading Safe Teams"), with `details`.
 * Throws for something that is not an email address.
 */
export async function findOrCreateLearner(
  db: Database | Tx,
  input: {
    email: string;
    reason: string;
    details?: Record<string, unknown>;
    /** The person's name, when the step knows it (the name a buyer gave Stripe); else one made from the address. */
    name?: string | null;
  },
): Promise<Person> {
  const email = input.email.trim().toLowerCase();
  if (!isEmailAddress(email)) throw new Error("Not an email address.");
  const find = async () => {
    const [p] = await db
      .select({ id: user.id, email: user.email, name: user.name, banned: user.banned })
      .from(user)
      .where(await emailIs(email))
      .limit(1);
    return p;
  };
  const existing = await find();
  if (existing)
    return {
      userId: existing.id,
      email: existing.email,
      name: existing.name,
      created: false,
      banned: Boolean(existing.banned),
    };
  const id = crypto.randomUUID();
  const now = new Date();
  const name = givenName(input.name) || (email.split("@")[0] ?? email);
  const made = await db
    .insert(user)
    .values({
      id,
      ...(await sealedPerson({ name, email })),
      emailVerified: false,
      role: "learner",
      createdAt: now,
      updatedAt: now,
    } as typeof user.$inferInsert)
    .onConflictDoNothing()
    .returning({ id: user.id });
  if (made.length) await reindexPeople(db, [id]);
  if (made.length === 0) {
    // Someone else made it a moment ago.
    const other = await find();
    if (!other) throw new Error("The account could not be made.");
    return {
      userId: other.id,
      email: other.email,
      name: other.name,
      created: false,
      banned: Boolean(other.banned),
    };
  }
  // Asked for their name at their first sign-in (docs/features/sign-in-and-sessions.md).
  await db.insert(selfSignups).values({ userId: id });
  await db.insert(auditEvents).values({
    actorId: null,
    actorKind: "system",
    action: "person.account-made",
    target: email,
    details: { userId: id, reason: input.reason, ...(input.details ?? {}) },
  });
  return { userId: id, email, name, created: true, banned: false };
}

/** Tells the add-ons that act on it about a person this step made, once the account is saved. */
export const announceNewPerson = (db: Database, userId: string) =>
  emitAddonEvent(db, "person.added", { userId });

/**
 * An email that carries a sign-in link in place of the plain sign-in email: its kind for the email log, its wording
 * with {placeholders}, the values to fill in and which placeholder takes the link, and why the person got it.
 */
export type LinkEmail = {
  kind: LogKind;
  template: { subject: string; body: string };
  values: Record<string, string>;
  /** The placeholder the sign-in link fills, such as "courseLink". */
  linkField: string;
  /** "You got this email because you bought a course on Northfield Academy." */
  reason: string;
};

/** Emails being sent now in place of the sign-in email, by address; each is taken once. */
const pending = new Map<string, LinkEmail>();

/** The email to send with the link to this address in place of the sign-in email, if one is waiting. */
export function takeLinkEmail(email: string): LinkEmail | undefined {
  const key = email.trim().toLowerCase();
  const found = pending.get(key);
  pending.delete(key);
  return found;
}

/**
 * Emails a one-time sign-in link to a person who has an account, landing them on `next` once signed in. With
 * `message`, the link goes in that email instead of the plain sign-in email, so one email does both jobs (a
 * purchase's "Course bought"). The link works once and for the site's sign-in link time, as every link does.
 * Returns false when it could not be sent; the reason is in the server's log.
 */
export async function emailSignInLink(
  services: Pick<AppServices, "auth">,
  input: { email: string; next: string; message?: LinkEmail },
): Promise<boolean> {
  const email = input.email.trim().toLowerCase();
  if (input.message) pending.set(email, input.message);
  try {
    await services.auth.api.signInMagicLink({
      body: { email, callbackURL: safeNext(input.next, "/start"), errorCallbackURL: "/?error=link" },
      headers: new Headers(),
    });
    return true;
  } catch (error) {
    logError("sign-in.link-not-sent", error);
    return false;
  } finally {
    pending.delete(email);
  }
}
