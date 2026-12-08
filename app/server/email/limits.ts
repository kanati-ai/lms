/**
 * The email service's own limits, as the queue sees them (decision 0063). Cloudflare's Email Service binding answers
 * with a `code` on the error it throws (https://developers.cloudflare.com/email-service/api/send-emails/workers-api/):
 * `E_RATE_LIMIT_EXCEEDED` when the sending rate or the number of sends at once is reached, and
 * `E_DAILY_LIMIT_EXCEEDED` when the account's daily quota is used
 * (https://developers.cloudflare.com/email-service/platform/limits/). The SMTP adapter turns an SMTP server's
 * equivalent replies into the same two codes, so the queue reads one thing whatever sends the email.
 */

export const RATE_LIMIT_CODE = "E_RATE_LIMIT_EXCEEDED";
export const DAILY_LIMIT_CODE = "E_DAILY_LIMIT_EXCEEDED";

/** "rate": sending too fast, try again soon. "daily": the service's quota for the day is used. */
export type ProviderLimit = "rate" | "daily";

/** An email service's answer that it is sending too fast, or has used its daily quota. */
export class ProviderLimitError extends Error {
  readonly code: string;
  constructor(
    readonly limit: ProviderLimit,
    message: string,
  ) {
    super(message);
    this.name = "ProviderLimitError";
    this.code = limit === "daily" ? DAILY_LIMIT_CODE : RATE_LIMIT_CODE;
  }
}

/** Which of the service's limits an error says was reached, or null for any other refusal. */
export function providerLimit(error: unknown): ProviderLimit | null {
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (code === DAILY_LIMIT_CODE) return "daily";
  if (code === RATE_LIMIT_CODE) return "rate";
  return null;
}

/**
 * An SMTP server's reply that it is sending too fast or has used the day's quota. SMTP has no single code for
 * either, so the reply's code and words are read: a quota for the day ("Daily sending quota exceeded", 5.4.5) is
 * "daily"; 421, 454 and the 4.7.x throttling replies, or words such as "rate limit", "too many messages" or
 * "throttling", are "rate". Anything else is an ordinary refusal, retried by the queue as before.
 */
export function smtpLimit(error: unknown): ProviderLimit | null {
  const e = error as { responseCode?: unknown; response?: unknown; message?: unknown } | null;
  const status = Number(e?.responseCode ?? 0);
  const text = `${String(e?.response ?? "")} ${String(e?.message ?? "")}`;
  // "Over quota" on its own is a full mailbox at the other end (5.2.2), the recipient's problem, not the sender's.
  if (/daily|per day|\b24 ?hours?\b|sending quota|message quota|\b5\.4\.5\b/i.test(text) && status !== 250)
    return "daily";
  if (
    status === 421 ||
    status === 454 ||
    /\b4\.7\.(0|1|28)\b/.test(text) ||
    /rate limit|too many (messages|emails|mails|connections|recipients)|throttl|slow down/i.test(text)
  )
    return "rate";
  return null;
}
