import { isSafePackagePath, packageContentType } from "~/config/scorm-package";
import { scormApi, scormBridge } from "~/config/scorm-runtime";
import { previousSecretFor } from "~/server/crypto.server";
import { newNonce } from "~/server/security";
import type { Storage } from "~/server/storage/types";

/**
 * The content address (decision 0008): a second web address that serves SCORM packages and nothing else.
 * Packages are other people's code; run from here, they cannot read or act on a learner's account on the
 * site's own address. Package files are reached by a signed link that expires, so the content address
 * needs no sign-in, database or cookies.
 */

const TOKEN_HOURS = 24;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const encoder = new TextEncoder();

function base64url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sign(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`${secret}:content-address`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64url(await crypto.subtle.sign("HMAC", key, encoder.encode(text))).slice(0, 32);
}

/** A link token for one package, valid for 24 hours. */
export async function packageToken(secret: string, packageId: string, now = Date.now()): Promise<string> {
  // Rounded to the hour, so the link stays the same while a page reloads its data and a running package is not restarted.
  const expires = (Math.floor(now / 3_600_000) * 3600 + TOKEN_HOURS * 3600).toString(36);
  return `${packageId}.${expires}.${await sign(secret, `${packageId}.${expires}`)}`;
}

/** The package id a token is for, or null if it is forged, damaged or out of date. */
export async function readToken(secret: string, token: string, now = Date.now()): Promise<string | null> {
  const [id, expires, sig, extra] = token.split(".");
  if (!id || !expires || !sig || extra !== undefined || !UUID.test(id)) return null;
  if (Number.parseInt(expires, 36) * 1000 < now) return null;
  // While the site's secret is being changed (decision 0039), links signed with the previous one still work until
  // they expire, so a package someone has open keeps loading.
  const previous = previousSecretFor(secret);
  for (const s of previous ? [secret, previous] : [secret])
    if (sameText(await sign(s, `${id}.${expires}`), sig)) return id;
  return null;
}

/** Compares in constant time. */
function sameText(expected: string, given: string): boolean {
  if (expected.length !== given.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export interface ContentConfig {
  secret: string;
  storage: Storage;
  /** The site's own address, the only one allowed to hold packages and talk to them. */
  siteOrigin: string;
  contentOrigin: string;
}

/** The content address for a site: CONTENT_URL, or in development the same server under 127.0.0.1. */
export function contentOriginFor(
  contentURL: string | undefined,
  baseURL: string,
  production: boolean,
): string | null {
  if (contentURL) {
    try {
      return new URL(contentURL).origin;
    } catch {
      return null;
    }
  }
  if (production) return null;
  const base = new URL(baseURL);
  if (base.hostname !== "localhost") return null;
  base.hostname = "127.0.0.1";
  return base.origin;
}

export const isContentRequest = (request: Request, contentOrigin: string | null) =>
  contentOrigin !== null && new URL(request.url).host === new URL(contentOrigin).host;

const baseHeaders = (config: ContentConfig): Record<string, string> => ({
  "X-Content-Type-Options": "nosniff",
  // Links carry a token, so they are never passed on to other sites.
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-site",
  ...(config.contentOrigin.startsWith("https:") ? { "Strict-Transport-Security": "max-age=63072000" } : {}),
});

const notFound = (config: ContentConfig) =>
  new Response("Not found", {
    status: 404,
    headers: { ...baseHeaders(config), "Content-Type": "text/plain; charset=utf-8" },
  });

/** The page that holds a package: offers the SCORM API to it and passes every save to the course home. */
function runtimePage(config: ContentConfig, token: string, nonce: string): string {
  const settings = JSON.stringify({
    parentOrigin: config.siteOrigin,
    packageRoot: `${config.contentOrigin}/p/${token}/`,
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Course package</title>
<style>html,body{margin:0;height:100%;background:#fff}iframe{border:0;width:100%;height:100%;display:block}</style>
</head><body>
<script nonce="${nonce}">
var __name = function (f) { return f; };
${scormApi.toString()}
${scormBridge.toString()}
${scormBridge.name}(window, ${settings.replace(/</g, "\\u003c")});
</script>
</body></html>`;
}

/** Answers a request made to the content address. */
export async function handleContentRequest(request: Request, config: ContentConfig): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response("Not allowed", { status: 405, headers: baseHeaders(config) });
  const url = new URL(request.url);
  const parts = url.pathname.split("/");
  const [, area, token] = parts;
  if ((area !== "r" && area !== "p") || !token) return notFound(config);
  const packageId = await readToken(config.secret, token);
  if (!packageId)
    return new Response("This link has expired. Reload the course home.", {
      status: 403,
      headers: baseHeaders(config),
    });

  if (area === "r") {
    if (parts.length !== 3) return notFound(config);
    // Its one script runs by this answer's one-off code; nothing written into the page could.
    const nonce = newNonce();
    return new Response(runtimePage(config, token, nonce), {
      headers: {
        ...baseHeaders(config),
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": [
          "default-src 'none'",
          `script-src 'nonce-${nonce}'`,
          "style-src 'unsafe-inline'",
          "frame-src 'self'",
          `frame-ancestors ${config.siteOrigin}`,
        ].join("; "),
      },
    });
  }

  let path: string;
  try {
    path = parts.slice(3).map(decodeURIComponent).join("/");
  } catch {
    return notFound(config);
  }
  if (!isSafePackagePath(path)) return notFound(config);
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const file = await config.storage.get(
    `scorm/${packageId}/${path}`,
    range ? { start: Number(range[1]), end: range[2] ? Number(range[2]) : undefined } : undefined,
  );
  if (!file) return notFound(config);
  const headers: Record<string, string> = {
    ...baseHeaders(config),
    "Content-Type": packageContentType(path),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    // Packages run their own scripts and may use media from elsewhere; they can only be shown inside the
    // page that holds them, on this address, inside the site's own pages.
    "Content-Security-Policy": [
      // The site's own address too, so cmi5 and xAPI courses can reach its record store (decision 0016).
      `default-src 'self' ${config.siteOrigin} https: data: blob: 'unsafe-inline' 'unsafe-eval'`,
      "object-src 'none'",
      "base-uri 'self'",
      `frame-ancestors 'self' ${config.siteOrigin}`,
    ].join("; "),
  };
  if (request.method === "HEAD") await file.body.cancel();
  const body = request.method === "HEAD" ? null : file.body;
  if (file.range) {
    headers["Content-Range"] = `bytes ${file.range.start}-${file.range.end}/${file.size}`;
    headers["Content-Length"] = String(file.range.end - file.range.start + 1);
    return new Response(body, { status: 206, headers });
  }
  headers["Content-Length"] = String(file.size);
  return new Response(body, { headers });
}
