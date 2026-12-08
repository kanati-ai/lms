import { type SenderSetup, senderFor } from "~/config/email-sender";
import type { Settings } from "~/config/model";
import { errorFields, logWarning } from "~/server/log";
import { providerLimit } from "./limits";
import type { EmailMessage, EmailSender } from "./types";

const NO_SETUP: SenderSetup = { from: "", provider: "none", allowed: [] };

/**
 * Whether the service refused who the email is from: Cloudflare's codes for a sender it cannot send as, or an SMTP
 * or other reply that names the sender or the from address.
 */
export function isSenderRefusal(error: unknown): boolean {
  // "Too many messages from this account" is the service's limit, not a refusal of the sender (decision 0063).
  if (providerLimit(error)) return false;
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (code.startsWith("E_SENDER")) return true;
  const text = String((error as Error | null)?.message ?? error);
  return /\bsender\b|\bfrom\b|send ?as|not verified|not allowed to send/i.test(text);
}

/**
 * Sends an email from the site: under the sender name set in Site and branding, and from its sender address when
 * the site's email service can send from it (app/config/email-sender.ts). If the service refuses either, the email
 * is sent again exactly as before branding (from the site's own address, under its own name), so a mistake in the
 * hosting set-up never stops mail.
 */
export async function sendFromSite(
  sender: EmailSender,
  message: EmailMessage,
  look: Settings["emailLook"],
  siteName: string,
): Promise<void> {
  const from = senderFor(look, siteName, sender.setup ?? NO_SETUP);
  try {
    await sender.send({ ...message, from });
  } catch (error) {
    // Anything else (a refused recipient, a busy service) is left to the queue to try again later.
    if (!isSenderRefusal(error)) throw error;
    logWarning("email.sender-refused", {
      sender: from.name,
      instead: "the site's own address",
      error: errorFields(error),
    });
    const { from: _unused, ...plain } = message;
    await sender.send(plain);
  }
}
