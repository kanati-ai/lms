import * as z from "zod";
import { isEmailAddress, MAX_EMAIL_LENGTH } from "~/config/email-address";

/**
 * Inbound connections (decision 43): what another system may do through the site's API, how its key looks, and what
 * an enrolment request must hold. Shared by the API, the Connections tab and the tests; nothing here touches the
 * database.
 */

/**
 * What a connection may be allowed to do. `byDefault` is whether a new connection starts with it ticked; reading
 * results is never ticked for one, and a connection made before it existed gains it only when an administrator
 * changes the connection.
 */
export const CONNECTION_PERMISSIONS = {
  enrol: {
    label: "Enrol people on courses",
    about: "Make accounts for people who don't have one, enrol them and email them a sign-in link",
    byDefault: true,
  },
  "results.read": {
    label: "Read results",
    about:
      "Read the progress, final exam results, completions, certificates and CPD hours of people on its courses, and check certificates",
    byDefault: false,
  },
} as const;
export type ConnectionPermission = keyof typeof CONNECTION_PERMISSIONS;
export const isConnectionPermission = (v: string): v is ConnectionPermission =>
  Object.hasOwn(CONNECTION_PERMISSIONS, v);

/** The start of every key, so it can be recognised (and found by secret scanners) wherever it turns up. */
export const KEY_START = "klc_";
const KEY_PATTERN = /^klc_([0-9a-f]{8})_([A-Za-z0-9_-]{43})$/;

/** A key's visible prefix (looked up) and the whole key, or null when it is not in the key's form at all. */
export function parseKey(value: string): { prefix: string; key: string } | null {
  const m = KEY_PATTERN.exec(value);
  return m ? { prefix: `${KEY_START}${m[1]}`, key: value } : null;
}

/**
 * The start of every access token (ASVS 3.5.2): what another system gets for its key at POST /api/v1/token and
 * sends with each request. A key itself opens nothing but the token address.
 */
export const TOKEN_START = "kat_";
/** How long an access token works: 15 minutes, then the system exchanges its key again. */
export const ACCESS_TOKEN_SECONDS = 900;

/** The longest name a connection can have. */
export const MAX_NAME = 100;
/** The largest body an API request may carry: an enrolment is a few hundred bytes. */
export const MAX_BODY_BYTES = 16 * 1024;
/** Requests each key may make in a minute. */
export const KEY_RATE = { max: 120, windowSeconds: 60 } as const;
/** Refused keys from one network address in ten minutes before it is told to wait. */
export const FAILURE_RATE = { max: 20, windowSeconds: 600 } as const;
/** How long a request's Idempotency-Key is remembered. */
export const IDEMPOTENCY_HOURS = 24;
/** How long the log of calls is kept. */
export const CALL_LOG_DAYS = 90;
// The end dates every key is given, shared with the record store's connections (app/lib/key-dates.ts).
export { dayFrom, endOfDayInLondon, KEY_MAX_DAYS, KEY_SUGGESTED_DAYS } from "~/lib/key-dates";

/** An Idempotency-Key: 1 to 255 visible ASCII characters. */
export const isIdempotencyKey = (v: string) => /^[\x21-\x7e]{1,255}$/.test(v);

const text = (max: number) =>
  z
    .string({ error: "Give this as text." })
    .trim()
    .max(max, `At most ${max} characters.`)
    .refine(
      (v) => ![...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127),
      "Control characters are not allowed.",
    );

/** POST /api/v1/enrolments. Fields not listed are refused, so nothing unexpected is ever saved. */
export const enrolmentRequest = z.strictObject({
  email: z
    .string({ error: "Give the person's email address." })
    .trim()
    .max(MAX_EMAIL_LENGTH, `At most ${MAX_EMAIL_LENGTH} characters.`)
    .refine(isEmailAddress, "This is not an email address."),
  name: text(200).refine((v) => v.length > 0, "Give the person's name."),
  courseId: z.string({ error: "Give the course's id." }).trim().max(64, "This is not a course id."),
  externalRef: text(200)
    .refine((v) => v.length > 0, "Leave it out, or give the other system's reference.")
    .optional(),
  sendWelcome: z.boolean({ error: "Give true or false." }).optional(),
});
export type EnrolmentRequest = z.infer<typeof enrolmentRequest>;

/** Problem details' list of invalid fields: a JSON Pointer to each and the first thing wrong with it. */
export function fieldErrors(error: z.ZodError): { pointer: string; detail: string }[] {
  const out = new Map<string, string>();
  for (const i of error.issues) {
    if (i.code === "unrecognized_keys")
      for (const k of i.keys) out.set(`#/${k}`, "This field is not part of an enrolment.");
    else {
      const pointer = `#/${i.path.map(String).join("/")}`;
      if (!out.has(pointer)) out.set(pointer, i.message);
    }
  }
  return [...out].map(([pointer, detail]) => ({ pointer, detail }));
}

/** A connection's state, from its dates. */
export function connectionState(
  c: { revokedAt: Date | string | null; expiresAt: Date | string | null },
  now = new Date(),
): "active" | "expired" | "revoked" {
  if (c.revokedAt) return "revoked";
  if (c.expiresAt && new Date(c.expiresAt).getTime() <= now.getTime()) return "expired";
  return "active";
}
