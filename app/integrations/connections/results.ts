import { isEmailAddress, MAX_EMAIL_LENGTH } from "~/config/email-address";

/**
 * Reading results through a connection (decision 46): the filters a caller may give, how many results a page holds
 * and the cursor that leads to the next page. Shared by the API and the tests; nothing here touches the database.
 */

/** Results on a page when the caller doesn't say, and the most it may ask for. */
export const RESULTS_PAGE = { size: 50, max: 200 } as const;

export type ResultsFilters = {
  courseId: string | null;
  personId: string | null;
  externalRef: string | null;
  /** Lower case. */
  email: string | null;
  updatedSince: Date | null;
};

export type ResultsQuery = { filters: ResultsFilters; limit: number; cursor: string | null };

/** One query parameter that is wrong, and what is wrong with it (in problem details' `errors`). */
export type ParameterError = { parameter: string; detail: string };

/** The parameters GET /results takes. */
export const LIST_PARAMETERS = [
  "courseId",
  "personId",
  "externalRef",
  "email",
  "updatedSince",
  "limit",
  "cursor",
] as const;
/** The parameters GET /people/{personId}/results takes: the person is in the address. */
export const PERSON_PARAMETERS = ["courseId", "updatedSince", "limit", "cursor"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A person's id on the site, as the API shows it. */
export const PERSON_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** ISO 8601 date and time with a time zone, to the second at least and the microsecond at most. */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const hasControl = (v: string) => [...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);

/**
 * Checks a results request's query. Every problem is listed, one per parameter: a parameter the address doesn't
 * take, one given twice or empty, and each value not in its form. A page size over the most is refused rather than
 * cut down, so a caller is never left thinking it has every result.
 */
export function parseResultsQuery(
  params: URLSearchParams,
  allowed: readonly string[],
): { ok: true; query: ResultsQuery } | { ok: false; errors: ParameterError[] } {
  const errors = new Map<string, string>();
  const seen = new Map<string, string>();
  for (const [name, value] of params) {
    if (!allowed.includes(name)) errors.set(name, "This address doesn't take this parameter.");
    else if (seen.has(name)) errors.set(name, "Give this once.");
    else if (value.trim() === "") errors.set(name, "Leave it out, or give a value.");
    seen.set(name, value.trim());
  }
  const get = (name: string) => (errors.has(name) ? undefined : seen.get(name));
  const filters: ResultsFilters = {
    courseId: null,
    personId: null,
    externalRef: null,
    email: null,
    updatedSince: null,
  };
  const courseId = get("courseId");
  if (courseId !== undefined) {
    if (UUID.test(courseId)) filters.courseId = courseId.toLowerCase();
    else errors.set("courseId", "This is not a course id.");
  }
  const personId = get("personId");
  if (personId !== undefined) {
    if (PERSON_ID.test(personId)) filters.personId = personId;
    else errors.set("personId", "This is not a person's id.");
  }
  const externalRef = get("externalRef");
  if (externalRef !== undefined) {
    if (externalRef.length > 200) errors.set("externalRef", "At most 200 characters.");
    else if (hasControl(externalRef)) errors.set("externalRef", "Control characters are not allowed.");
    else filters.externalRef = externalRef;
  }
  const email = get("email");
  if (email !== undefined) {
    if (email.length > MAX_EMAIL_LENGTH || !isEmailAddress(email))
      errors.set("email", "This is not an email address.");
    else filters.email = email.toLowerCase();
  }
  const since = get("updatedSince");
  if (since !== undefined) {
    const d = new Date(since);
    if (!DATE_TIME.test(since) || Number.isNaN(d.getTime()))
      errors.set(
        "updatedSince",
        "Give a date and time in ISO 8601 with a time zone, such as 2026-11-20T09:00:00Z.",
      );
    else filters.updatedSince = d;
  }
  let limit: number = RESULTS_PAGE.size;
  const size = get("limit");
  if (size !== undefined) {
    if (!/^\d{1,6}$/.test(size) || Number(size) < 1) errors.set("limit", "Give a whole number from 1.");
    else if (Number(size) > RESULTS_PAGE.max) errors.set("limit", `At most ${RESULTS_PAGE.max}.`);
    else limit = Number(size);
  }
  const cursor = get("cursor");
  if (cursor !== undefined && !decodeCursor(cursor))
    errors.set("cursor", "This is not a cursor this API gave.");
  if (errors.size)
    return { ok: false, errors: [...errors].map(([parameter, detail]) => ({ parameter, detail })) };
  return { ok: true, query: { filters, limit, cursor: cursor ?? null } };
}

/**
 * Where a page ends: the query it belongs to (a fingerprint of the connection, the address and the filters), and
 * the last result's change time, to the microsecond, and enrolment. It is opaque to callers and gives no access of
 * its own: every page is limited to the connection's courses whatever the cursor says.
 */
export type Cursor = { query: string; after: string; id: string };

const AFTER = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const QUERY = /^[0-9a-f]{16}$/;

const toBase64Url = (text: string) => btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const encodeCursor = (c: Cursor) => toBase64Url(`1|${c.query}|${c.after}|${c.id}`);

export function decodeCursor(value: string): Cursor | null {
  if (value.length > 200 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  let text: string;
  try {
    text = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return null;
  }
  const [v, query, after, id, ...rest] = text.split("|");
  if (v !== "1" || rest.length || !query || !after || !id) return null;
  if (!QUERY.test(query) || !AFTER.test(after) || !UUID.test(id)) return null;
  return { query, after, id: id.toLowerCase() };
}

/** The fingerprint a cursor carries, so one from another query, address or connection is refused. */
export async function queryFingerprint(connectionId: string, scope: string, f: ResultsFilters) {
  const text = JSON.stringify([
    connectionId,
    scope,
    f.courseId,
    f.personId,
    f.externalRef,
    f.email,
    f.updatedSince?.toISOString() ?? null,
  ]);
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
