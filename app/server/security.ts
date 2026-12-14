/**
 * Security headers applied to every response by both entry points. Scripts run only from the site's own files or
 * when they carry the answer's one-off code (a nonce): a script written into a page by anyone else does not run.
 */
/** Kanati's video store, where the how-to videos and their captions play from (decision 0103; app/config/help-videos.ts). */
export const VIDEO_STORE_ORIGIN = "https://videos.kanati.ai";

export interface HeaderOptions {
  production: boolean;
  /**
   * Sends the content security policy. On a live site always; the built site under test sends it too, so the
   * browser tests run every page under it. Only the development server, whose live reloading writes scripts into
   * the page, goes without. Defaults to `production`.
   */
  csp?: boolean;
  /** This answer's one-off code: the page's own scripts carry it (app/entry.server.tsx). */
  nonce?: string;
  /** The address SCORM packages run from, which the site's pages may hold in a frame. */
  contentOrigin?: string | null;
  /** The site's own pages may hold this page in a frame: the phone and tablet previews of a course (selfFramed). */
  selfFrame?: boolean;
  /** Other addresses the site's forms may send a browser to, such as a payment page (decision 42). */
  formTargets?: readonly string[];
}

/**
 * A course preview shown inside the site's own page at a phone's or tablet's width ("frame=preview"), so it lays
 * out as it would on that device. Only the site itself may frame it; every other page refuses to be framed.
 */
export function selfFramed(url: URL): boolean {
  return url.pathname.startsWith("/learn/") && url.searchParams.get("frame") === "preview";
}

/** What pages may ask the browser for: nothing, except where a page says otherwise (the review's microphone). */
export const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=()";
/** The review page records spoken comments, so it may use the microphone, from this site only (decision 0057). */
export const REVIEW_PERMISSIONS_POLICY = "camera=(), microphone=(self), geolocation=(), payment=()";

/** A new one-off code for one answer: 128 random bits, base64. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

export function securityHeaders(options: HeaderOptions): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": options.selfFrame ? "SAMEORIGIN" : "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
  };
  if (options.production) headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains";
  if (options.csp ?? options.production) {
    headers["Content-Security-Policy"] = [
      "default-src 'self'",
      `script-src 'self'${options.nonce ? ` 'nonce-${options.nonce}'` : ""}`,
      // Styles written into elements (React's style attributes) stay allowed: they cannot run anything.
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      // A spoken review comment is played back from the browser before it is added (decision 0057). Kanati's how-to
      // videos and their captions play from its video store, loaded only when someone presses play (decision 0103,
      // rule I24).
      `media-src 'self' blob: ${VIDEO_STORE_ORIGIN}`,
      "font-src 'self'",
      "connect-src 'self'",
      `frame-src 'self'${options.contentOrigin ? ` ${options.contentOrigin}` : ""}`,
      "object-src 'none'",
      "base-uri 'self'",
      `form-action 'self'${(options.formTargets ?? []).map((t) => ` ${t}`).join("")}`,
      options.selfFrame ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    ].join("; ");
  }
  return headers;
}

export function withSecurityHeaders(response: Response, options: HeaderOptions): Response {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(securityHeaders(options))) {
    if (!secured.headers.has(name)) secured.headers.set(name, value);
  }
  return secured;
}

/**
 * Refuses a request that would change something when a browser says it comes from another website, including the
 * site's own content address (security review M2, 12 November 2026). Browsers send Origin, and Sec-Fetch-Site, with
 * every such request; programs that are not browsers send neither and are let through, since a forged request
 * needs a browser holding someone's sign-in. The record store (/xapi), Claude's connection (/mcp) and the sign-in
 * library's app endpoints (/api/auth/oauth2/...) are called from elsewhere by design and check their own tokens. A
 * SAML login service posts its answer from its own page to a connection's SAML return address
 * (/sign-in/sso/<connection>/saml, decision 44), which accepts only a signed answer to a request the same browser
 * started. Gives the refusal to send, or null to carry on.
 */
export function crossSiteRefusal(request: Request, baseURL: string): Response | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const path = new URL(request.url).pathname;
  if (
    path === "/xapi" ||
    path.startsWith("/xapi/") ||
    path === "/mcp" ||
    path.startsWith("/api/auth/oauth2/") ||
    /^\/sign-in\/sso\/[a-z0-9-]{1,40}\/saml$/.test(path)
  )
    return null;
  const own = new URL(baseURL).origin;
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const foreign =
    (origin !== null && origin !== own) || (site !== null && site !== "same-origin" && site !== "none");
  return foreign
    ? new Response("This request came from another website, so it was refused.", {
        status: 403,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    : null;
}
