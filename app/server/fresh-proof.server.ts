import { eq } from "drizzle-orm";
import { redirect } from "react-router";
import { safeNext } from "~/config/next";
import { loadSettings } from "~/config/store.server";
import { sessionChecks, verification } from "~/db/schema";
import { emailBrandFor } from "~/server/email/brand";
import { sendFromSite } from "~/server/email/send";
import { templatedEmail } from "~/server/email/templates";
import { hasPasskey } from "~/server/passkeys.server";
import type { AppServices } from "~/server/services";
import { currentSession } from "~/server/session.server";
import { hasCheck, proved } from "~/server/sign-in-check.server";

/**
 * Fresh proof of who someone is before the riskiest actions (ASVS 4.0.3 V3.3.4 and V4.3.3;
 * docs/features/sign-in-and-sessions.md): signing out their other devices, adding or removing a passkey, and in
 * administration giving or changing a user type, resetting someone's multi-factor authentication, deleting a
 * person, signing everyone out and changing how people sign in. Proof counts for FRESH_MINUTES. It is the strongest
 * way the person has: a passkey or a code from their app, or for someone with neither, an emailed link opened in
 * the same browser. Passing the second check at sign-in counts, and so, for someone with neither, does the emailed
 * sign-in link itself.
 */

export const FRESH_MINUTES = 10;
const LINK_MINUTES = 10;

/** When this sign-in last proved who the person is, or null. */
export async function proofTime(
  services: AppServices,
  s: { id: string; userId: string; createdAt: Date },
): Promise<Date | null> {
  const [c] = await services.db
    .select({ passedAt: sessionChecks.passedAt, provedAt: sessionChecks.provedAt })
    .from(sessionChecks)
    .where(eq(sessionChecks.sessionId, s.id));
  const strong = (await hasCheck(services.db, s.userId)) || (await hasPasskey(services.db, s.userId));
  const times = [c?.provedAt, c?.passedAt, strong ? null : s.createdAt].filter((t): t is Date => Boolean(t));
  return times.length ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;
}

/** Whether the person signed in on this request proved who they are within the last FRESH_MINUTES. */
export async function hasFreshProof(services: AppServices, request: Request, now = new Date()) {
  const { result } = await currentSession(services, request);
  if (!result) return false;
  const at = await proofTime(services, {
    id: result.session.id,
    userId: result.user.id,
    createdAt: new Date(result.session.createdAt),
  });
  return Boolean(at && now.getTime() - at.getTime() <= FRESH_MINUTES * 60_000);
}

/** The confirm page, coming back to `back` afterwards. */
export const confirmAddress = (back: string) =>
  `/account/confirm?${new URLSearchParams({ next: safeNext(back, "/home") })}`;

/** Goes on only with fresh proof; otherwise sends the person to confirm who they are, then back to `back`. */
export async function requireFreshProof(services: AppServices, request: Request, back: string) {
  if (await hasFreshProof(services, request)) return;
  throw redirect(confirmAddress(back));
}

async function hashToken(token: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Emails a link that proves who they are for this sign-in only: it works once, for 10 minutes, and only in the
 * browser that asked for it. Only a hash of it is kept, and it is not written to the email log.
 */
export async function emailConfirmLink(
  services: AppServices,
  person: { id: string; email: string; name: string },
  sessionId: string,
  next: string,
) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  await services.db.insert(verification).values({
    id: crypto.randomUUID(),
    identifier: `kanati-confirm:${await hashToken(token)}`,
    value: JSON.stringify({ sessionId, userId: person.id, next: safeNext(next, "/home") }),
    expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
  });
  const settings = await loadSettings(services.db, services.siteName);
  const link = `${services.baseURL}/account/confirm?token=${token}`;
  const message = templatedEmail({
    to: person.email,
    template: {
      subject: "Confirm it's you on {site}",
      body: "Hello {firstName},\n\nYou asked to confirm it's you on {site}, to carry on with a change to your account. Open this link in the same browser within {minutes} minutes:\n\n{confirmLink}\n\nIf you did not ask for this, ignore this email; nothing changes.",
    },
    values: {
      site: settings.site.name,
      firstName: person.name.trim().split(/\s+/)[0] ?? person.name,
      minutes: String(LINK_MINUTES),
      confirmLink: link,
    },
    colours: { background: settings.branding.primaryColour, text: settings.branding.primaryTextColour },
    brand: emailBrandFor(settings, services.baseURL),
    footer: { reason: `You got this email because you asked to confirm it's you on ${settings.site.name}.` },
  });
  await sendFromSite(
    services.email,
    { ...message, ...(settings.site.supportEmail ? { replyTo: settings.site.supportEmail } : {}) },
    settings.emailLook,
    settings.site.name,
  );
}

/**
 * Takes an emailed link once. It counts only in the sign-in it was sent for; anywhere else it is used up and
 * refused, so a link forwarded or intercepted proves nothing.
 */
export async function takeConfirmLink(
  services: AppServices,
  token: string,
  sessionId: string,
): Promise<{ ok: true; next: string } | { ok: false; message: string }> {
  if (!/^[0-9a-f]{64}$/.test(token)) return { ok: false, message: "That link isn't right." };
  const [row] = await services.db
    .delete(verification)
    .where(eq(verification.identifier, `kanati-confirm:${await hashToken(token)}`))
    .returning();
  if (!row || row.expiresAt.getTime() < Date.now())
    return { ok: false, message: "That link has expired or was already used. Ask for a new one." };
  const v = JSON.parse(row.value) as { sessionId: string; next: string };
  if (v.sessionId !== sessionId)
    return { ok: false, message: "Open the link in the same browser you asked for it from." };
  await proved(services.db, sessionId);
  return { ok: true, next: v.next };
}
