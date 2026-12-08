import nodemailer from "nodemailer";
import { ProviderLimitError, smtpLimit } from "~/server/email/limits";
import type { EmailMessage, EmailSender } from "~/server/email/types";

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
  /** Further addresses (or domains) the SMTP account is known to send as (EMAIL_SENDER_ADDRESSES). */
  allowed?: readonly string[];
  /** Tests only: accept the test server's self-signed certificate. Never set on a real site. */
  allowSelfSignedCertificate?: boolean;
}

/** SMTP email for Node.js hosts (any mail provider that offers SMTP). Always over TLS. */
export function createSmtpEmailSender(config: SmtpConfig): EmailSender {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.password },
    tls: config.allowSelfSignedCertificate ? { rejectUnauthorized: false } : undefined,
  });
  return {
    setup: { from: config.from, provider: "smtp", allowed: config.allowed ?? [] },
    async send(message) {
      try {
        await deliver(message);
      } catch (error) {
        // "Sending too fast" and "today's quota is used" reach the queue as the same codes Cloudflare's binding
        // gives (app/server/email/limits.ts), so it slows down or waits for tomorrow rather than counting a failure.
        const limit = smtpLimit(error);
        if (limit) throw new ProviderLimitError(limit, String((error as Error)?.message ?? error));
        throw error;
      }
    },
  };
  async function deliver(message: EmailMessage) {
    await transport.sendMail({
      from: message.from?.name
        ? { name: message.from.name, address: message.from.address ?? config.from }
        : (message.from?.address ?? config.from),
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      ...(message.cc?.length ? { cc: message.cc } : {}),
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      ...(message.attachments?.length
        ? {
            attachments: message.attachments.map((a) => ({
              filename: a.filename,
              contentType: a.type,
              content: Buffer.from(a.content),
            })),
          }
        : {}),
    });
  }
}
