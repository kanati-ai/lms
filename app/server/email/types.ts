import type { SenderSetup } from "~/config/email-sender";

/** A file sent with an email, such as a certificate. */
export interface EmailAttachment {
  filename: string;
  /** Its media type, such as application/pdf. */
  type: string;
  content: Uint8Array;
}

/** A message the LMS sends. Every email provider adapter accepts this shape. */
export interface EmailMessage {
  to: string;
  /**
   * Who it is from: a name, and an address only when the site's email service can send from it (see
   * `senderStatus` in app/config/email-sender.ts). Without an address the site's own is used.
   */
  from?: { name: string; address?: string };
  subject: string;
  text: string;
  html: string;
  /** Also sent to these addresses, visibly. */
  cc?: string[];
  /** Where replies go, when not to the sending address. */
  replyTo?: string;
  attachments?: EmailAttachment[];
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
  /** The site's own sending address and what the service can confirm; absent for test stand-ins. */
  setup?: SenderSetup;
}
