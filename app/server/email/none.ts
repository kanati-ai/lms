import { logWarning } from "~/server/log";
import type { EmailSender } from "./types";

/**
 * The email service of a visitor demo (decision 0030): nothing is ever sent. Every page that could send is locked
 * and the queue is never run there, so this is the last line: anything that still tries is refused and logged.
 */
export function createNoEmailSender(): EmailSender {
  return {
    async send(_message) {
      logWarning("email.not-sent", { reason: "a visitor demo sends no email" });
      throw new Error("No email is sent from the demo.");
    },
  };
}
