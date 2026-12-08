/**
 * The sign-in library's addresses (/api/auth/*) that may be reached from outside the site (security review S4).
 * The library also offers addresses for managing people (create, change user type, sign in as someone, delete,
 * ban, set a password), sessions and Claude's connections; the site does all of that through its own pages, with
 * its own rules and audit log, so those addresses answer "Not found". The site's own server code still calls the
 * library directly, which this list does not affect.
 */
const OPEN = new Set([
  // The link in a sign-in email, and signing out.
  "/magic-link/verify",
  "/sign-out",
  "/get-session",
  // Where the library sends a browser when something goes wrong.
  "/error",
  // Claude's connection (decision 0015): the OAuth 2.1 steps and the keys that sign its tokens. Approving a
  // connection is done only on the site's own approval page, which calls the library itself after the site's checks
  // (the second sign-in check, the session limits, who may connect), so the library's own approval and "continue"
  // addresses, which know none of those checks, answer "Not found" from outside.
  "/jwks",
  "/oauth2/authorize",
  "/oauth2/token",
  "/oauth2/register",
  "/oauth2/revoke",
  "/oauth2/introspect",
  "/oauth2/userinfo",
  "/oauth2/end-session",
]);

/** True when the address under /api/auth may be passed to the sign-in library. */
export function authPathOpen(pathname: string): boolean {
  const prefix = "/api/auth";
  if (!pathname.startsWith(`${prefix}/`)) return false;
  return OPEN.has(pathname.slice(prefix.length).replace(/\/+$/, ""));
}

/**
 * Where Claude's connection may send a person back after they approve it (security review S6). Claude's own
 * callback (and the address Claude has said it may move to), or an address on the person's own computer, which is
 * how apps installed on a computer receive the answer. Any app may register itself and call itself "Claude", but an
 * approval can only ever return to Claude or to the person's own machine, never to someone else's server.
 * Claude's callbacks: support.claude.com, "Building custom connectors via remote MCP servers".
 */
const CLAUDE_CALLBACKS = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
]);
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function claudeReturnAllowed(uri: string): boolean {
  if (CLAUDE_CALLBACKS.has(uri)) return true;
  try {
    const url = new URL(uri);
    return (
      url.protocol === "http:" && LOOPBACK.has(url.hostname) && !url.username && !url.password && !url.hash
    );
  } catch {
    return false;
  }
}

/**
 * An app registering for Claude's connection may name an address for the site's server to call whenever the
 * person signs out (OpenID "back-channel logout"). Claude does not use it, and it would have the site's server call
 * an address the app chose, so it is dropped before the app is saved (security review S6).
 */
export function registrationWithoutLogoutAddress(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const {
    backchannel_logout_uri: _uri,
    backchannel_logout_session_required: _required,
    ...rest
  } = body as Record<string, unknown>;
  return rest;
}
