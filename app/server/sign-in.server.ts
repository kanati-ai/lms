import { eq } from "drizzle-orm";
import { describeDevice } from "~/config/device";
import { isEmailAddress } from "~/config/email-address";
import { safeNext } from "~/config/next";
import { loadSettings } from "~/config/store.server";
import { auditEvents, groupMembers, groups, selfSignups, signInEvents, user } from "~/db/schema";
import { emitAddonEvent } from "~/server/addons/events.server";
import { logError } from "~/server/log";
import { emailIs, reindexPeople, sealedPerson } from "~/server/people-store.server";
import { privacyPublished } from "~/server/policies.server";
import { clientAddress, limitKey, withinLimit } from "~/server/rate-limit.server";
import { forget, remember, scopeOf } from "~/server/request-cache";
import type { AppServices } from "~/server/services";

export type SignInRequestResult =
  | { sent: true; email: string; error: null; status: 200 }
  | { sent: false; email: string; error: string; status: 400 | 429 | 503 };

const TOO_MANY = "Too many sign-in requests. Wait 15 minutes and try again.";

/** Every answer takes at least this long, so how quickly it comes back says nothing about who has an account. */
const STEADY_MS = 900;

/**
 * Handles a request for a sign-in link: checks the address, applies the limits (5 per address and
 * 30 per connection in 15 minutes), and emails a link only if the address has an account. The answer
 * is the same either way, so the page never reveals who has an account.
 */
export async function requestSignInLink(
  services: AppServices,
  request: Request,
  rawEmail: string,
  next = "/start",
): Promise<SignInRequestResult> {
  const started = Date.now();
  const email = rawEmail.trim().toLowerCase();
  // The shared check refuses anything over 254 characters before looking further, so a huge input costs nothing.
  if (!isEmailAddress(email)) {
    return { sent: false, email, error: "Enter a valid email address, like name@example.com.", status: 400 };
  }
  const address = clientAddress(request);
  // Limits per address (5 in 15 minutes, 20 a day) and per network (30 in 15 minutes), kept without the address
  // itself (security review M11).
  const allowed =
    (await withinLimit(services.db, await limitKey("sign-in:email", email), 5, 15 * 60)) &&
    (await withinLimit(services.db, await limitKey("sign-in:email-day", email), 20, 24 * 60 * 60)) &&
    (await withinLimit(services.db, await limitKey("sign-in:ip", address), 30, 15 * 60));
  if (!allowed) return { sent: false, email, error: TOO_MANY, status: 429 };

  let [existing]: ({ id: string; banned: boolean | null } | undefined)[] = await services.db
    .select({ id: user.id, banned: user.banned })
    .from(user)
    .where(await emailIs(email))
    .limit(1);
  // Self sign-up, when the site allows it for this email domain (docs/features/sign-in-and-sessions.md).
  if (!existing) existing = await selfSignUp(services, email);
  // Deactivated people get no link; the answer is the same, so the page never reveals it.
  if (existing && !existing.banned) {
    try {
      await services.auth.api.signInMagicLink({
        body: { email, callbackURL: safeNext(next, "/start"), errorCallbackURL: "/?error=link" },
        headers: request.headers,
      });
      await services.db.insert(signInEvents).values({
        userId: existing.id,
        kind: "link-requested",
        device: describeDevice(request.headers.get("user-agent")),
      });
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 429)
        return { sent: false, email, error: TOO_MANY, status: 429 };
      // The answer stays the same as for an address with no account, so a failure reveals nothing (M11); the
      // failure is in the log, and the person can ask again.
      logError("sign-in.email", error);
    }
  }
  const wait = STEADY_MS - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return { sent: true, email, error: null, status: 200 };
}

/** Creates a learner account for someone signing themselves up with an approved email domain, or nothing. */
async function selfSignUp(services: AppServices, email: string) {
  const s = (await loadSettings(services.db, services.siteName)).sessions;
  const domain = email.split("@")[1] ?? "";
  if (!s.selfSignUp || !s.domains.includes(domain)) return undefined;
  // Nothing about a person is kept before the site has a privacy notice saying how it is used (ASVS 8.3.3).
  if (!(await privacyPublished(services.db))) return undefined;
  const id = crypto.randomUUID();
  const now = new Date();
  await services.db.transaction(async (tx) => {
    await tx.insert(user).values({
      id,
      ...(await sealedPerson({ name: email.split("@")[0] ?? email, email })),
      emailVerified: false,
      role: "learner",
      createdAt: now,
      updatedAt: now,
    } as typeof user.$inferInsert);
    await reindexPeople(tx, [id]);
    await tx.insert(selfSignups).values({ userId: id });
    if (s.signUpGroupId) {
      const [g] = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.id, s.signUpGroupId))
        .limit(1);
      if (g) await tx.insert(groupMembers).values({ userId: id, groupId: g.id }).onConflictDoNothing();
    }
    await tx.insert(auditEvents).values({
      actorId: id,
      actorKind: "person",
      action: "person.self-signup",
      target: email,
      details: { userId: id, groupId: s.signUpGroupId || null },
    });
  });
  await emitAddonEvent(services.db, "person.added", { userId: id });
  return { id, banned: false };
}

/** Whether someone who signed themselves up still has to give their name. */
export async function needsName(db: AppServices["db"], userId: string) {
  return remember(`signup:${scopeOf(db)}:${userId}`, () => readNeedsName(db, userId));
}

async function readNeedsName(db: AppServices["db"], userId: string) {
  const [row] = await db
    .select({ completedAt: selfSignups.completedAt })
    .from(selfSignups)
    .where(eq(selfSignups.userId, userId))
    .limit(1);
  return Boolean(row && !row.completedAt);
}

export async function completeSignUp(db: AppServices["db"], userId: string) {
  await db.update(selfSignups).set({ completedAt: new Date() }).where(eq(selfSignups.userId, userId));
  forget("signup:");
}
