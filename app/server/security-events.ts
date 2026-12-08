/**
 * Security events (docs/it/logs-and-alerts.md): what an answer the site gave says about security, read from the
 * request and the answer alone, so that every page, action and sign-in is covered in the one place each host's entry
 * point sends its answers through (server/app.ts and workers/app.ts). Kept free of the database, so it can be tested
 * on its own.
 */

import type { AlertKind } from "~/config/security-alerts";

export type SecurityKind = "sign-in.refused" | "access.refused" | "input.rejected" | "limit.reached";

export type SecurityEvent = { kind: SecurityKind; reason: string };

/** The alert each kind of event counts towards (app/config/security-alerts.ts). */
export function alertFor(kind: SecurityKind): AlertKind {
  return {
    "sign-in.refused": "signInRefusals",
    "access.refused": "accessRefusals",
    "input.rejected": "rejectedInput",
    "limit.reached": "limitsReached",
  }[kind] as AlertKind;
}

/** The page path a request is for, without React Router's ".data" ending for data requests. */
export function pagePath(pathname: string): string {
  const p = pathname.replace(/\.data$/, "");
  return p === "/_root" ? "/" : p || "/";
}

/** A short code from the sign-in library, letters and underscores only, as a record may hold it. */
const code = (value: string | null) => (value ?? "").replace(/[^A-Za-z_]/g, "").slice(0, 40) || "unknown";

/** Answers that refuse what was sent as not acceptable: a bad form, a method not offered, too large, wrong type. */
const REJECTED_INPUT = new Set([400, 405, 413, 415, 422]);

/**
 * The security event an answer records, or null when it records none.
 *
 * - A sign-in link that does not sign anyone in (unknown, used, run out, or refused for the person) is a refused
 *   sign-in, as is a wrong code at the second sign-in check.
 * - A refusal of a page or action (401 or 403) is a refused access.
 * - A form or request refused as not acceptable (400, 405, 413, 415, 422) is rejected input.
 * - A request refused by the sign-in library's own limits is a limit reached. The site's other limits record their
 *   own (app/server/rate-limit.server.ts), so their answers are not counted twice.
 */
export function securityEventFor(r: {
  method: string;
  pathname: string;
  status: number;
  location?: string | null;
}): SecurityEvent | null {
  const path = pagePath(r.pathname);
  const method = r.method.toUpperCase();
  if (path === "/api/auth/magic-link/verify" && r.status >= 300 && r.status < 400 && r.location) {
    let to: URL;
    try {
      to = new URL(r.location, "http://site.invalid");
    } catch {
      return null;
    }
    const error = to.searchParams.get("error");
    if (error === "busy") return { kind: "limit.reached", reason: "sign-in links followed" };
    if (error !== null) return { kind: "sign-in.refused", reason: `sign-in link: ${code(error)}` };
    return null;
  }
  if (path === "/sign-in/check" && method === "POST" && r.status === 400)
    return { kind: "sign-in.refused", reason: "second sign-in check: wrong code" };
  if (r.status === 401 || r.status === 403)
    return { kind: "access.refused", reason: `refused (${r.status})` };
  if (r.status === 429 && path.startsWith("/api/auth/"))
    return { kind: "limit.reached", reason: "sign-in requests" };
  if (REJECTED_INPUT.has(r.status)) return { kind: "input.rejected", reason: `refused (${r.status})` };
  return null;
}

/**
 * A short tag for the address a request came from: the same address always gives the same tag, so records from one
 * source can be put together, but the address itself is not kept (it is personal data). Keyed with the site's
 * secret, so the tag cannot be turned back into the address by trying every one.
 */
export async function sourceTag(address: string | null, secret: string): Promise<string | null> {
  if (!address || address === "unknown") return null;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`security-source:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(address));
  return [...new Uint8Array(mac)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
