import type { EmailSender } from "./types";

/**
 * Development only: writes emails to the server log instead of sending them.
 * Refuses to run in production so sign-in links can never be exposed this way on a live site.
 */
export function createLogEmailSender(options: { production: boolean; from?: string }): EmailSender {
  if (options.production) {
    throw new Error("The log email sender is for local development only. Configure an email provider.");
  }
  return {
    setup: { from: options.from ?? "noreply@localhost.test", provider: "log", allowed: [] },
    async send(message) {
      console.info(
        `[email] to=${message.to}${message.from ? ` from="${message.from.name}" <${message.from.address ?? "site"}>` : ""}${message.cc?.length ? ` cc=${message.cc.join(",")}` : ""} subject="${message.subject}"${message.attachments?.length ? ` attachments=${message.attachments.map((a) => a.filename).join(",")}` : ""}\n${message.text}`,
      );
    },
  };
}
