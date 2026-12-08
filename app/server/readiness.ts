import { parseDemoMode } from "../config/demo-visitors.ts";

/**
 * Checks that a site is safe to run before it serves anyone. A production site with any problem
 * refuses to start (Node.js) or shows a maintenance page (Cloudflare) until it is fixed.
 */
export interface ReadinessInput {
  production: boolean;
  baseURL: string | undefined;
  secret: string | undefined;
  emailConfigured: boolean;
  /** Defaults to true for callers that do not use file storage. */
  storageConfigured?: boolean;
  /** The separate address SCORM packages run from, if set (CONTENT_URL). */
  contentURL?: string;
  /** DEMO_MODE, if set: empty or "off" for an ordinary site, "visitors" for the visitor demo (decision 0030). */
  demoMode?: string;
  /** The database's connection string, where the site makes the connection itself (Node.js; not Hyperdrive). */
  databaseURL?: string;
  /**
   * The certificate and private key files a Node.js site serves HTTPS with (TLS_CERT_FILE, TLS_KEY_FILE), so the
   * link from the host's proxy or load balancer is encrypted too. Given only by the Node.js server.
   */
  tls?: { cert?: string | undefined; key?: string | undefined };
  /** The S3 storage address, when files are kept in S3 or a service like it (S3_ENDPOINT). */
  s3Endpoint?: string;
}

/** True for an address on this computer: localhost, a name ending .localhost, 127.x.x.x or ::1. */
export function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || /^127(\.\d{1,3}){3}$/.test(h) || h === "::1";
}

const ENCRYPTED_SSLMODES = new Set(["require", "verify-ca", "verify-full"]);

/**
 * Why a database connection string would leave the connection unencrypted on a live site, or null when it is
 * encrypted or on this computer (security review M7). There is no way to switch encryption off for a database on
 * another machine, even one on a private network (ASVS 9.2.2).
 */
export function databaseEncryptionProblem(databaseURL: string): string | null {
  let url: URL;
  try {
    url = new URL(databaseURL);
  } catch {
    // A connection through a socket on this computer ("postgres://user@/db?host=/var/run/postgresql") has no host
    // name, which the web address reader refuses but the database library accepts.
    if (/[?&]host=(\/|%2f)/i.test(databaseURL)) return null;
    return "DATABASE_URL is not a database address (it should start postgres:// or postgresql://).";
  }
  const socket = url.searchParams.get("host") ?? "";
  if (url.hostname === "" || socket.startsWith("/") || isLocalHostname(url.hostname)) return null;
  const sslmode = (url.searchParams.get("sslmode") ?? "").toLowerCase();
  const ssl = (url.searchParams.get("ssl") ?? "").toLowerCase();
  // The database library's libpq setting makes sslmode=require (and verify-ca) skip checking the server's
  // certificate, so the link could be read by whoever sits in the middle (ASVS 1.9.2, 9.2.2).
  const libpq = (url.searchParams.get("uselibpqcompat") ?? "").toLowerCase();
  if (libpq !== "" && libpq !== "false")
    return "DATABASE_URL must not use uselibpqcompat: with it the database's certificate is not checked. Remove it and use sslmode=verify-full.";
  if (ENCRYPTED_SSLMODES.has(sslmode) || (sslmode === "" && (ssl === "true" || ssl === "1"))) return null;
  return "DATABASE_URL must ask for an encrypted connection, since the database is on another machine: add ?sslmode=verify-full (or sslmode=require) to it, and give the database server a certificate if it has none.";
}

/**
 * Words found in example and test secrets (this repository's tests, guides and settings examples use them) and in
 * secrets people make up. A random secret of 48 bytes in base64 contains one by chance fewer than once in ten million
 * times, and a hexadecimal one never can.
 */
const EXAMPLE_WORDS = /secret|example|change-?me|long-?enough|password|placeholder|replace-?this/i;

/** Better Auth's own fallback secret, used when none is given. */
const KNOWN_SECRETS = new Set(["better-auth-secret-12345678901234567890"]);

/**
 * True when a secret long enough to pass is still unsafe for a live site: a known example or test value, or one
 * that is plainly not random (fewer than 10 different characters, as in a repeated letter or a run of digits).
 */
export function unsafeSecret(secret: string): boolean {
  return KNOWN_SECRETS.has(secret) || EXAMPLE_WORDS.test(secret) || new Set(secret).size < 10;
}

export function readinessProblems(input: ReadinessInput): string[] {
  const problems: string[] = [];
  let url: URL | null = null;
  try {
    url = input.baseURL ? new URL(input.baseURL) : null;
  } catch {
    url = null;
  }
  if (!url) problems.push("BASE_URL is missing or not a web address.");
  else if (input.production && url.protocol !== "https:")
    problems.push("BASE_URL must start with https:// on a live site.");
  if (!input.secret || input.secret.length < 32) {
    problems.push("BETTER_AUTH_SECRET must be at least 32 random characters.");
  } else if (input.production && unsafeSecret(input.secret)) {
    problems.push(
      "BETTER_AUTH_SECRET is an example or test value, or is not random. Make a new one (for example `openssl rand -base64 48`).",
    );
  }
  if (input.production && !input.emailConfigured) {
    problems.push("No email provider is configured, so nobody could sign in.");
  }
  if (input.production && input.storageConfigured === false) {
    problems.push("No file storage is configured, so logos and course files could not be saved.");
  }
  if (input.contentURL) {
    let content: URL | null = null;
    try {
      content = new URL(input.contentURL);
    } catch {
      content = null;
    }
    if (!content) problems.push("CONTENT_URL is not a web address.");
    else if (input.production && content.protocol !== "https:")
      problems.push("CONTENT_URL must start with https:// on a live site.");
    else if (url && content.host === url.host)
      problems.push(
        "CONTENT_URL must be a different address from BASE_URL, so packages cannot reach learners' accounts.",
      );
    else if (url && (url.hostname.endsWith(`.${content.hostname}`) || content.hostname === url.hostname))
      problems.push("CONTENT_URL must not be a parent of BASE_URL's address.");
  }
  // Development and test settings show sign-in links in the log and need no HTTPS, so they run only on this computer.
  if (!input.production && url && !isLocalHostname(url.hostname))
    problems.push(
      "BASE_URL must be a localhost address in development or test mode: those settings are only for this computer.",
    );
  if (input.production && input.databaseURL !== undefined) {
    const problem = databaseEncryptionProblem(input.databaseURL);
    if (problem) problems.push(problem);
  }
  if (input.production && input.s3Endpoint !== undefined) {
    let s3: URL | null = null;
    try {
      s3 = new URL(input.s3Endpoint);
    } catch {
      s3 = null;
    }
    if (!s3) problems.push("S3_ENDPOINT is not a web address.");
    else if (s3.protocol !== "https:" && !isLocalHostname(s3.hostname))
      problems.push(
        "S3_ENDPOINT must start with https:// on a live site, so files are encrypted on their way.",
      );
  }
  if (input.production && input.tls && !(input.tls.cert && input.tls.key))
    problems.push(
      "TLS_CERT_FILE and TLS_KEY_FILE must name the site's certificate and private key: a live site serves only HTTPS, including the link from the host's proxy or load balancer (docs/install.md).",
    );
  if (parseDemoMode(input.demoMode) === null)
    problems.push('DEMO_MODE must be left out, or be "visitors" for the visitor demo.');
  return problems;
}
