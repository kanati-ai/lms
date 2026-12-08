import { eq } from "drizzle-orm";
import { logWarning } from "~/server/log";
import { jsonAnswer, problem } from "~/server/problem";
import { WEBHOOK_EVENTS } from "./config";
import { ProviderError } from "./provider";
import { type PurchaseContext, purchaseForMessage, refreshPurchase } from "./purchases.server";
import { purchaseMessages } from "./schema";
import { keyMode, noteMessage, readSecrets } from "./secrets.server";
import { readEvent, verifySignature } from "./stripe.server";

/** The most a message from Stripe may be: Stripe's own are a few kilobytes. */
export const MAX_MESSAGE_BYTES = 64 * 1024;

/**
 * Receives Stripe's messages (decision 42), at /api/v1/integrations/stripe/webhook. It accepts only POST, reads at
 * most 64 KB, checks the Stripe-Signature against the exact bytes received with the site's webhook secret and five
 * minutes' tolerance, refuses a message in the other mode, ignores one already dealt with, and takes no action the
 * signature has not covered: each message only prompts the site to ask Stripe for the payment's current state.
 * Errors are problem details (RFC 9457); the log names the reason and never a secret or what was sent.
 */
export async function handleWebhook(
  ctx: PurchaseContext,
  body: Uint8Array | undefined,
  signature: string | null,
  now = Date.now(),
): Promise<Response> {
  if (body === undefined) {
    logWarning("stripe.refused", { reason: "larger than 64 KB" });
    return problem(413, "Content too large", { detail: "A message may be at most 64 KB." });
  }
  const { webhook } = await readSecrets(ctx.db, ctx.secret);
  if (!webhook) {
    logWarning("stripe.refused", { reason: "no webhook secret saved" });
    return problem(400, "Not set up", { detail: "This site has no webhook signing secret saved." });
  }
  const check = await verifySignature(body, signature, webhook, now);
  if (!check.ok) {
    logWarning("stripe.refused", { reason: check.reason });
    return problem(400, "Signature not accepted", { detail: `The message was refused: ${check.reason}.` });
  }
  const event = readEvent(new TextDecoder().decode(body));
  if (!event) {
    logWarning("stripe.refused", { reason: "not an event" });
    return problem(400, "Not an event", { detail: "The message is not a Stripe event." });
  }
  const mode = await keyMode(ctx.db, ctx.secret);
  if (!mode || event.livemode !== (mode === "live")) {
    logWarning("stripe.refused", { reason: "the other mode" });
    return problem(400, "Wrong mode", {
      detail:
        mode === "live"
          ? "A test-mode message was sent to a live site."
          : "A live message was sent to a test-mode site.",
    });
  }
  await noteMessage(ctx.db);
  const [seen] = await ctx.db
    .select()
    .from(purchaseMessages)
    .where(eq(purchaseMessages.id, event.id))
    .limit(1);
  if (seen) return jsonAnswer(200, { received: true, repeat: true });
  // Other kinds are accepted and ignored, so a webhook set up with more of them does no harm.
  if ((WEBHOOK_EVENTS as readonly string[]).includes(event.type)) {
    const p = await purchaseForMessage(ctx.db, event.type, event.objectId, event.paymentIntent);
    if (p) {
      try {
        await refreshPurchase(ctx, p.id, "webhook", {
          failedHint: event.type === "checkout.session.async_payment_failed",
        });
      } catch (error) {
        // Stripe tries again later (for up to three days), so nothing is lost.
        const why = error instanceof ProviderError ? error.kind : "error";
        logWarning("stripe.retry-later", { reason: why });
        return problem(503, "Try again later", {
          detail: "Stripe could not be asked about the payment just now.",
          headers: { "Retry-After": "60" },
        });
      }
    }
  }
  await ctx.db.insert(purchaseMessages).values({ id: event.id, kind: event.type }).onConflictDoNothing();
  return jsonAnswer(200, { received: true });
}
