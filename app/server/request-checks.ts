import type { MiddlewareFunction } from "react-router";
import { logWarning, safePath } from "~/server/log";

/**
 * Checks every request meets before any page or address reads it, on every host (ASVS 13.1.5, 13.2.5, 14.5.1): it
 * uses a request type (HTTP method) the address takes, and a body it sends declares a type the address takes. Each
 * refusal is written to the log, so an attempt can be seen.
 */

type Rule = { methods: readonly string[]; types: readonly string[] | "any" };

const FORM = ["application/x-www-form-urlencoded", "multipart/form-data"] as const;
const JSON_ONLY = ["application/json"] as const;
const PAGE: Rule = { methods: ["GET", "HEAD", "POST"], types: [...FORM, "application/json"] };

/** Addresses with rules of their own, first match wins; every other address is a page (PAGE). */
const RULES: [RegExp, Rule][] = [
  // The record store: its documents may be of any type the course chose, but must say which (decision 0016).
  [
    /^\/xapi\/(activities\/state|activities\/profile|agents\/profile)$/,
    { methods: ["GET", "HEAD", "PUT", "POST", "DELETE", "OPTIONS"], types: "any" },
  ],
  [
    /^\/xapi(\/|$)/,
    {
      methods: ["GET", "HEAD", "PUT", "POST", "DELETE", "OPTIONS"],
      types: ["application/json", "multipart/mixed"],
    },
  ],
  // Claude's connection (MCP over HTTP): JSON, and DELETE to end a session.
  [/^\/mcp$/, { methods: ["GET", "HEAD", "POST", "DELETE"], types: JSON_ONLY }],
  // Stripe's notices, and the Integrations API, which names the types each of its own addresses takes.
  [/^\/api\/v1\/integrations\/stripe\/webhook$/, { methods: ["GET", "HEAD", "POST"], types: JSON_ONLY }],
  // The key exchange for an access token takes a form, as the OAuth 2.0 client credentials grant is sent (RFC 6749).
  [/^\/api\/v1\/token$/, { methods: ["POST"], types: [FORM[0]] }],
  [/^\/api\/v1\//, { methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], types: JSON_ONLY }],
  // The sign-in library: JSON from the site's pages; a form from the app sign-in (OAuth) token address.
  [/^\/api\/auth\//, { methods: ["GET", "HEAD", "POST"], types: ["application/json", FORM[0]] }],
  // A SAML login service posts its answer as a form.
  [/^\/sign-in\/sso\/[a-z0-9-]{1,40}\/saml$/, { methods: ["GET", "HEAD", "POST"], types: [FORM[0]] }],
  // Addresses the site's own pages call with JSON.
  [/^\/api\/client-log$/, { methods: ["POST"], types: JSON_ONLY }],
  // Review notes on a test site (decision 65): read, and changed with JSON from the site's own pages.
  [/^\/review-notes$/, { methods: ["GET", "HEAD", "POST"], types: JSON_ONLY }],
  [/^\/learn\/[^/]+\/(scorm|exam)\/[^/]+$/, { methods: ["POST"], types: JSON_ONLY }],
  [/^\/learn\/[^/]+\/(check|time|place)$/, { methods: ["POST"], types: JSON_ONLY }],
  [
    /^\/admin\/courses\/[^/]+\/(save|claude|rule-count|xapi-launch)$/,
    { methods: ["GET", "HEAD", "POST"], types: JSON_ONLY },
  ],
];

/** The page an address is for: a page's data request adds ".data" to it (the root's is "/_root.data"). */
export function pagePath(path: string): string {
  if (path === "/_root.data") return "/";
  return path.endsWith(".data") ? path.slice(0, -".data".length) : path;
}

export function ruleFor(path: string): Rule {
  const page = pagePath(path);
  for (const [pattern, rule] of RULES) if (pattern.test(page)) return rule;
  return PAGE;
}

/**
 * True when the request carries a body: it says how long it is, or it has one without saying (sent in pieces). A
 * request that says its body is empty has none.
 */
function hasBody(request: Request): boolean {
  const length = request.headers.get("content-length");
  if (length !== null && length.trim() !== "") return Number(length) !== 0;
  return request.headers.has("transfer-encoding") || request.body !== null;
}

/** The declared type without its parameters, in lower case; null when none is declared. */
export function mediaType(request: Request): string | null {
  const raw = request.headers.get("content-type");
  if (raw === null) return null;
  const type = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  return type === "" ? null : type;
}

export type Refusal = { status: 405 | 415; why: string; allow?: string };

/**
 * Why a request type is refused at an address, or null. Each host asks this first of every request, since React
 * Router itself answers request types it does not know (PROPFIND, say) before any of the site's code runs.
 */
export function methodRefusal(method: string, path: string): Refusal | null {
  const rule = ruleFor(path);
  if (rule.methods.includes(method.toUpperCase())) return null;
  return { status: 405, why: "method", allow: rule.methods.filter((m) => m !== "OPTIONS").join(", ") };
}

/** Why a request is refused, or null when it may go on. */
export function requestRefusal(request: Request): Refusal | null {
  const path = new URL(request.url).pathname;
  const method = request.method.toUpperCase();
  const wrong = methodRefusal(method, path);
  if (wrong) return wrong;
  const rule = ruleFor(path);
  if (method === "GET" || method === "HEAD" || method === "OPTIONS" || !hasBody(request)) return null;
  const type = mediaType(request);
  if (type === null) return { status: 415, why: "no type" };
  if (rule.types !== "any" && !rule.types.includes(type)) return { status: 415, why: "type" };
  return null;
}

/** Writes a refusal to the log, in the site's one format (app/server/log.ts): what was asked and where, never what it carried. */
export function recordRefusal(
  request: Request | { method: string; path: string; type: string | null },
  refusal: Refusal,
) {
  const asked =
    request instanceof Request
      ? { method: request.method, path: new URL(request.url).pathname, type: mediaType(request) }
      : request;
  logWarning("request.refused", {
    status: refusal.status,
    why: refusal.why,
    method: asked.method.toUpperCase().slice(0, 16),
    path: safePath(asked.path).slice(0, 200),
    type: (asked.type ?? "").slice(0, 100),
  });
}

const TEXT: Record<Refusal["status"], string> = {
  405: "This address does not take that kind of request.",
  415: "This address does not take what was sent: the kind of content it was sent as is not one it reads.",
};

/** The answer to a refused request. */
export function refusalResponse(refusal: Refusal): Response {
  return new Response(TEXT[refusal.status], {
    status: refusal.status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      ...(refusal.allow ? { Allow: refusal.allow } : {}),
    },
  });
}

/** Runs before every page, data request and address of the site (app/root.tsx). */
export const requestChecks: MiddlewareFunction<Response> = async ({ request }, next) => {
  const refusal = requestRefusal(request);
  if (!refusal) return next();
  recordRefusal(request, refusal);
  return refusalResponse(refusal);
};
