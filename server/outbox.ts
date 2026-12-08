import { appendFile } from "node:fs/promises";
import type { EmailSender } from "~/server/email/types";

/**
 * Test only: appends each email as a line of JSON to a file the browser tests read.
 * Refuses to run in production.
 */
export function createOutboxEmailSender(
  file: string,
  options: { production: boolean; from?: string; allowed?: readonly string[] },
): EmailSender {
  if (options.production) throw new Error("The outbox email sender is for automated tests only.");
  return {
    // Like the real services: the site's own address, or one listed in EMAIL_SENDER_ADDRESSES, can send.
    setup: {
      from: options.from ?? "noreply@lms.example.test",
      provider: "outbox",
      allowed: options.allowed ?? [],
    },
    async send(message) {
      // Addresses at refused.example.test stand for ones the email service refuses, as sending addresses too.
      if (message.from?.address?.endsWith("@refused.example.test"))
        throw new Error("Sender domain not verified.");
      if (message.to.endsWith("@refused.example.test"))
        throw new Error("The recipient address does not exist.");
      const attachments = message.attachments?.map((a) => ({
        filename: a.filename,
        type: a.type,
        bytes: a.content.length,
        start: new TextDecoder().decode(a.content.subarray(0, 5)),
      }));
      await appendFile(
        file,
        `${JSON.stringify({ ...message, attachments, sentAt: new Date().toISOString() })}\n`,
      );
    },
  };
}
