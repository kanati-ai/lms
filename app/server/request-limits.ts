import type { MiddlewareFunction } from "react-router";
import { SESSION_COOKIES } from "~/server/cookie-names";
import { logWarning, safePath } from "~/server/log";
import { clientAddress, limitKey, withinLimit } from "~/server/rate-limit.server";
import { pagePath } from "~/server/request-checks";
import { servicesContext } from "~/server/services";

/**
 * Limits on how much any one person or network may ask of the site (ASVS 11.1.4), on top of the limits on sign-in
 * links, connection keys and course records: requests to any page by someone not signed in (counted by their
 * network), requests by one signed-in session, downloads of people's data and reports, uploads, and calls through
 * Claude's connection. Each is counted in the database, so every server of a site shares one count. Past a limit
 * the answer is 429 with when to try again; nothing else changes.
 */

export const LIMITS = {
  /** Any page or address, signed out, from one network. Generous: an office shares one address. */
  public: { max: 600, windowSeconds: 60 },
  /** Any page or address, from one signed-in session, its pictures and files included. */
  session: { max: 3000, windowSeconds: 60 },
  /** Downloads of people's data, reports and records, by one person. */
  export: { max: 30, windowSeconds: 600 },
  /** Uploads (any form sent with files), by one person, or one network when signed out. */
  upload: { max: 120, windowSeconds: 3600 },
  /** Calls through Claude's connection, by one connection. */
  claude: { max: 120, windowSeconds: 60 },
} as const;
export type LimitKind = keyof typeof LIMITS;

/** Addresses that hand over a file of people's data, a report or records (each ends in /file, /export or /data). */
const EXPORTS = [
  /\/file$/,
  /\/export$/,
  /^\/account\/privacy\/data$/,
  /^\/admin\/terms\/acceptances$/,
  /^\/admin\/courses\/[^/]+\/sources\/[^/]+\/download$/,
  /^\/admin\/courses\/[^/]+\/review\/report-file$/,
];

/** Addresses with limits of their own, counted there (the record store, the Integrations API, sign-in). */
const OWN_LIMITS = [/^\/xapi(\/|$)/, /^\/api\/v1\//, /^\/api\/auth\//];

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

/**
 * The session token in the request's sign-in cookie when the cookie carries the site's own signature, or null. Only
 * the signature is checked, which needs no database: a made-up cookie counts as signed out.
 */
export async function signedSession(request: Request, secret: string): Promise<string | null> {
  for (const name of SESSION_COOKIES) {
    const raw = cookie(request, name);
    if (!raw) continue;
    let value: string;
    try {
      value = decodeURIComponent(raw);
    } catch {
      continue;
    }
    const dot = value.lastIndexOf(".");
    if (dot < 1) continue;
    const token = value.slice(0, dot);
    const signature = value.slice(dot + 1);
    if (signature.length !== 44) continue;
    try {
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["verify"],
      );
      const bytes = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
      if (await crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(token))) return token;
    } catch {
      // Not a signature: counts as signed out.
    }
  }
  return null;
}

/** The counts a request adds to, by kind and key. */
export async function countsFor(request: Request, secret: string): Promise<[LimitKind, string][]> {
  const path = pagePath(new URL(request.url).pathname);
  const counts: [LimitKind, string][] = [];
  if (path === "/mcp") {
    const auth = request.headers.get("authorization") ?? "";
    counts.push(["claude", await limitKey("claude", auth || clientAddress(request))]);
    return counts;
  }
  if (OWN_LIMITS.some((p) => p.test(path))) return counts;
  const session = await signedSession(request, secret);
  const who = session ? await limitKey("session", session) : await limitKey("public", clientAddress(request));
  counts.push(session ? ["session", who] : ["public", who]);
  if (EXPORTS.some((p) => p.test(path))) counts.push(["export", await limitKey("export", session ?? who)]);
  const type = request.headers.get("content-type") ?? "";
  if (request.method === "POST" && /^multipart\/form-data/i.test(type))
    counts.push(["upload", await limitKey("upload", session ?? who)]);
  return counts;
}

/** The answer past a limit. */
export function tooMany(kind: LimitKind): Response {
  return new Response("That is more than this site takes in a short time. Wait a minute and try again.", {
    status: 429,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": String(LIMITS[kind].windowSeconds),
    },
  });
}

/** Runs before every page, data request and address of the site (app/root.tsx). */
export const requestLimits: MiddlewareFunction<Response> = async ({ request, context }, next) => {
  const services = context.get(servicesContext);
  for (const [kind, key] of await countsFor(request, services.secret)) {
    const limit = LIMITS[kind];
    if (!(await withinLimit(services.db, key, limit.max, limit.windowSeconds))) {
      logWarning("request.limited", { kind, path: safePath(request.url) });
      return tooMany(kind);
    }
  }
  return next();
};
