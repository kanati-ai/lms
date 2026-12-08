import { UndeliverableAddressError, undeliverableReason } from "~/config/undeliverable";
import type { EmailSender } from "./types";

/** An address as Cloudflare's binding takes it: a plain address, or one with a display name. */
type CloudflareAddress = string | { email: string; name?: string };

/** Minimal shape of Cloudflare's Email Sending binding (`send_email`). */
export interface CloudflareSendEmailBinding {
  send(message: {
    from: CloudflareAddress;
    to: string;
    subject: string;
    text?: string;
    html?: string;
    cc?: string[];
    replyTo?: string;
    attachments?: { content: string; filename: string; type: string; disposition: "attachment" }[];
  }): Promise<unknown>;
}

/**
 * Sends through Cloudflare Email Sending, from an address on a domain onboarded for sending. `allowed` lists further
 * addresses (or domains) whoever runs the hosting has set up (EMAIL_SENDER_ADDRESSES); see app/config/email-sender.ts.
 */
export function createCloudflareEmailSender(
  binding: CloudflareSendEmailBinding,
  from: string,
  allowed: readonly string[] = [],
): EmailSender {
  return {
    setup: { from, provider: "cloudflare", allowed },
    async send(message) {
      // Never ask Cloudflare to send where no email can arrive: each bounce counts against the sending domain.
      const refused = undeliverableReason(message.to);
      if (refused) throw new UndeliverableAddressError(refused);
      const cc = message.cc?.filter((a) => !undeliverableReason(a));
      const address = message.from?.address ?? from;
      await binding.send({
        from: message.from?.name ? { email: address, name: message.from.name } : address,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(cc?.length ? { cc } : {}),
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        ...(message.attachments?.length
          ? {
              attachments: message.attachments.map((a) => ({
                content: toBase64(a.content),
                filename: a.filename,
                type: a.type,
                disposition: "attachment" as const,
              })),
            }
          : {}),
      });
    },
  };
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
