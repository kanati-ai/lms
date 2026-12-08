/**
 * A check that a form was sent at a person's speed (ASVS 11.1.2). Each page the site draws carries a stamp of when
 * it was drawn, signed with the site's secret so it can't be made up or moved; a form that takes it sends it back,
 * and is refused if it comes back sooner than a person could have filled it in, or with no stamp, a made-up one or
 * one more than a day old. Exams are watched in their own way: answers given faster than a person could read the
 * question are flagged for the exam's owner (docs/features/exam-integrity.md).
 */

/** The field a form sends its page's stamp in. */
export const STAMP_FIELD = "_drawn";

/** The least time, in milliseconds, a person takes to write and send a help request. */
export const HELP_REQUEST_MS = 2_000;
/** The least time a person takes to read a course's offer and choose Buy. */
export const BUY_MS = 1_500;
const MOST_AGE_MS = 24 * 3600 * 1000;

async function mac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`form-timing:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The stamp for a page drawn now. */
export async function formStamp(secret: string, now = Date.now()): Promise<string> {
  return `${now}.${await mac(secret, String(now))}`;
}

export type Timing = "ok" | "too-quick" | "no-stamp";

/** Whether a form came back at a person's speed. */
export async function formTiming(
  stamp: unknown,
  secret: string,
  leastMs: number,
  now = Date.now(),
): Promise<Timing> {
  if (typeof stamp !== "string") return "no-stamp";
  const m = /^(\d{13})\.([0-9a-f]{32})$/.exec(stamp);
  if (!m) return "no-stamp";
  const drawn = Number(m[1]);
  if ((await mac(secret, String(drawn))) !== m[2]) return "no-stamp";
  if (now - drawn > MOST_AGE_MS || drawn > now + 60_000) return "no-stamp";
  return now - drawn < leastMs ? "too-quick" : "ok";
}

/** What a person is told when a form is refused for its timing. */
export const TIMING_MESSAGES: Record<Exclude<Timing, "ok">, string> = {
  "too-quick": "That was sent faster than a person could write it. Wait a moment, then send it again.",
  "no-stamp": "This page has been open too long to send from. Reload the page, then send it again.",
};
