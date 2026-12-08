import { loadSettings } from "~/config/store.server";
import type { Database } from "~/server/db";

/**
 * Which other websites a browser lets call the record store (decision 0016, ASVS 14.5.3). The store uses no cookies,
 * only its own credentials, but a browser still lets only the websites on a strict list read its answers: the site
 * itself, its content address (where course packages run) and the websites an administrator lists on Learning
 * records. A page with no address of its own (the "null" origin: a sandboxed frame or a file opened from a disk) is
 * never on it. Programs that are not browsers are not affected, since they do not ask.
 */

const SHARED: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, HEAD, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, X-Experience-API-Version, If-Match, If-None-Match, Accept-Language",
  "Access-Control-Expose-Headers":
    "ETag, Last-Modified, X-Experience-API-Version, X-Experience-API-Consistent-Through",
  "Access-Control-Max-Age": "86400",
};

/** The websites a browser may call the record store from: the site, its content address and those listed. */
export async function recordStoreOrigins(
  db: Database,
  own: { siteOrigin: string; contentOrigin: string | null },
): Promise<string[]> {
  const settings = await loadSettings(db);
  return [
    own.siteOrigin,
    ...(own.contentOrigin ? [own.contentOrigin] : []),
    ...settings.recordStore.websites,
  ];
}

/** True when the website a browser says a request came from is on the list. "null" never is. */
export function originAllowed(origin: string | null, allowed: readonly string[]): origin is string {
  if (origin === null || origin === "null") return false;
  return allowed.some((a) => a.toLowerCase() === origin.toLowerCase());
}

/** The cross-origin headers for one answer: the caller named only when it is on the list. */
export function corsHeaders(origin: string | null, allowed: readonly string[]): Record<string, string> {
  // Answers differ by caller, so nothing in between may give one caller's answer to another.
  const vary = { Vary: "Origin" };
  if (!originAllowed(origin, allowed)) return vary;
  return { ...vary, ...SHARED, "Access-Control-Allow-Origin": origin };
}

/** The answer to a browser's preflight request for the record store, or null for any other request. */
export function xapiPreflight(
  method: string,
  path: string,
  origin: string | null,
  allowed: readonly string[],
): Response | null {
  if (method !== "OPTIONS" || !path.startsWith("/xapi/")) return null;
  return new Response(null, { status: 204, headers: corsHeaders(origin, allowed) });
}

/** The same answer with the cross-origin headers for its caller in place of any it had. */
export function withCors(response: Response, origin: string | null, allowed: readonly string[]): Response {
  const out = new Response(response.body, response);
  for (const name of [...out.headers.keys()])
    if (name.toLowerCase().startsWith("access-control-")) out.headers.delete(name);
  for (const [name, value] of Object.entries(corsHeaders(origin, allowed))) out.headers.set(name, value);
  return out;
}
