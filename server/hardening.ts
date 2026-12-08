import { readFileSync } from "node:fs";
import type { IncomingHttpHeaders, IncomingMessage, RequestListener, ServerResponse } from "node:http";
import https from "node:https";
import type { PoolConfig } from "pg";
import { logError, logEvent } from "../app/server/log.ts";

/**
 * Protections the Node.js server adds itself, which Cloudflare gives a Worker without asking (security review M7):
 * a limit on the size of a request, the visitor's address taken only from a source the site trusts, a move from
 * http to https behind the host's TLS proxy, and time limits on the database. Kept apart from server/app.ts so they
 * can be tested on their own, and read by `npm run doctor` too.
 */

/** The largest request the site accepts: the same as Cloudflare's own limit, so both hosts refuse the same uploads. */
export const MAX_REQUEST_BYTES = 100 * 1024 * 1024;

/** Which header, if any, carries the visitor's address from the host's own proxy or load balancer (TRUST_PROXY). */
export type TrustProxy = { header: string | null; hops: number };

/**
 * Reads TRUST_PROXY and TRUST_PROXY_HOPS. Left out, the site is reached directly and the connection's own address is
 * the visitor's. Otherwise TRUST_PROXY names the one header the proxy in front sets: `x-forwarded-for` (each proxy
 * adds the address it saw at the end, so the entry TRUST_PROXY_HOPS from the end is the visitor's), or a header that
 * holds one address, such as `x-real-ip`. Returns the reason when a value is not usable.
 */
export function trustProxyFrom(env: Record<string, string | undefined>): TrustProxy | string {
  const header = (env.TRUST_PROXY ?? "").trim().toLowerCase();
  const hopsText = (env.TRUST_PROXY_HOPS ?? "").trim();
  const hops = hopsText === "" ? 1 : Number(hopsText);
  if (!Number.isInteger(hops) || hops < 1 || hops > 10)
    return "TRUST_PROXY_HOPS must be a whole number from 1 to 10: how many proxies stand in front of the site.";
  if (header === "") return { header: null, hops };
  if (!/^[a-z0-9-]{1,64}$/.test(header))
    return 'TRUST_PROXY must be the name of the header your proxy sets with the visitor\'s address, such as "x-forwarded-for".';
  return { header, hops };
}

/** An address as a proxy may write it, without the port some add ("203.0.113.7:51234", "[2001:db8::1]:443"). */
function bareAddress(value: string): string | null {
  const v = value.trim();
  const bracketed = /^\[([0-9a-fA-F:.]+)\](?::\d+)?$/.exec(v);
  if (bracketed) return bracketed[1] ?? null;
  const withPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(v);
  if (withPort) return withPort[1] ?? null;
  return /^[0-9a-fA-F:.]{2,45}$/.test(v) ? v : null;
}

/**
 * The visitor's address: the connection's own when no proxy is trusted, or the one the trusted proxy reported. Null
 * when it cannot be told; the site's limits then count the request under one shared key rather than skipping it.
 */
export function trustedClientAddress(
  headers: IncomingHttpHeaders,
  socketAddress: string | undefined,
  trust: TrustProxy,
): string | null {
  if (!trust.header) return socketAddress ? bareAddress(socketAddress) : null;
  const raw = headers[trust.header];
  const value = Array.isArray(raw) ? raw.join(",") : raw;
  if (!value) return null;
  const entries = value
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  // Entries nearer the start were written by whoever sent the request, so only the trusted proxies' own are used.
  const picked = trust.header === "x-forwarded-for" ? entries[entries.length - trust.hops] : entries.at(-1);
  return picked ? bareAddress(picked) : null;
}

/** Where a request that the trusted proxy says arrived over plain http should go instead; null when it need not move. */
export function httpsTarget(
  headers: IncomingHttpHeaders,
  url: string,
  origin: string,
  trust: TrustProxy,
): string | null {
  if (!trust.header || !origin.startsWith("https://")) return null;
  const raw = headers["x-forwarded-proto"];
  const proto = (Array.isArray(raw) ? raw[0] : raw)?.split(",")[0]?.trim().toLowerCase();
  if (proto !== "http") return null;
  // Only the path and query are carried over, never resolved as an address of their own.
  const target = new URL(origin);
  const query = url.indexOf("?");
  target.pathname = query === -1 ? url : url.slice(0, query);
  target.search = query === -1 ? "" : url.slice(query);
  return target.toString();
}

function refuseTooLarge(res: ServerResponse, after?: () => void) {
  if (res.headersSent) {
    after?.();
    return;
  }
  res.writeHead(413, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" });
  res.end("That is more than this site accepts in one request.", after);
}

/**
 * Limits a request's body to `max` bytes, counting each piece as it arrives rather than believing Content-Length
 * (which a sender sets as it likes, or leaves out). The pieces are counted as the HTTP parser hands them over, so
 * nothing is read early or copied. Past the limit the sender is answered 413 and the connection is closed. Returns
 * false when the request was refused at once.
 */
export function limitBody(req: IncomingMessage, res: ServerResponse, max: number): boolean {
  const declared = Number(req.headers["content-length"] ?? 0);
  if (Number.isFinite(declared) && declared > max) {
    refuseTooLarge(res, () => req.destroy());
    return false;
  }
  let seen = 0;
  let over = false;
  const push = req.push.bind(req);
  req.push = (chunk: unknown, encoding?: BufferEncoding) => {
    if (over) return false;
    if (chunk !== null && chunk !== undefined) {
      seen += typeof chunk === "string" ? Buffer.byteLength(chunk) : (chunk as Uint8Array).byteLength;
      if (seen > max) {
        over = true;
        refuseTooLarge(res, () => req.destroy());
        return false;
      }
    }
    return push(chunk, encoding);
  };
  return true;
}

export type GuardOptions = {
  production: boolean;
  trust: TrustProxy;
  /** The site's address, and the content address if there is one: a request for either moves to its https form. */
  siteOrigin: string;
  contentOrigin: string | null;
  maxBytes?: number;
};

/**
 * Runs first for every request on the Node.js server: moves plain http to https (live sites behind a trusted proxy),
 * sets the visitor's address in the one header the site reads (cf-connecting-ip, the name Cloudflare uses, so the
 * shared code reads it the same way on both hosts; any copy the visitor sent is replaced), and limits the body.
 */
export function guard(options: GuardOptions) {
  const max = options.maxBytes ?? MAX_REQUEST_BYTES;
  const contentHost = options.contentOrigin ? new URL(options.contentOrigin).host : null;
  return (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => {
    if (options.production) {
      const origin =
        contentHost && req.headers.host === contentHost && options.contentOrigin
          ? options.contentOrigin
          : options.siteOrigin;
      const target = httpsTarget(req.headers, req.url ?? "/", origin, options.trust);
      if (target) {
        res.writeHead(req.method === "GET" || req.method === "HEAD" ? 301 : 308, { Location: target });
        res.end();
        return;
      }
    }
    const address = trustedClientAddress(req.headers, req.socket.remoteAddress, options.trust);
    if (address) req.headers["cf-connecting-ip"] = address;
    else delete req.headers["cf-connecting-ip"];
    if (!limitBody(req, res, max)) return;
    next();
  };
}

/**
 * The database pool's settings. Every query has 10 seconds: the client stops waiting (query_timeout) and the
 * database stops working on it (statement_timeout) at the same moment, so an abandoned query does not hold a
 * connection. A connection that cannot be made in 10 seconds fails rather than queueing visitors behind it, and one
 * left inside an unfinished transaction is closed after 30 seconds, releasing its locks.
 */
export function nodePoolOptions(connectionString: string): PoolConfig {
  return {
    connectionString,
    max: 10,
    query_timeout: 10_000,
    statement_timeout: 10_000,
    connectionTimeoutMillis: 10_000,
    idle_in_transaction_session_timeout: 30_000,
  };
}

/**
 * The headers the site's own built files (scripts, styles, pictures) are sent with on the Node.js server, the same
 * protections as its pages (ASVS 14.4.4, 14.4.5): given to express.static as its `setHeaders` (server.js).
 */
export function staticFileHeaders(headers: Record<string, string>) {
  return (res: ServerResponse, path: string) => {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    // Drawings are text too, so they name their character set (ASVS 14.4.1); express names it for the others.
    if (path.endsWith(".svg")) res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  };
}

/** The addresses development and test servers listen on: this computer only, never the network. */
export const LOOPBACK_HOSTS = ["127.0.0.1", "::1"] as const;

/** The oldest TLS version the site's own HTTPS server accepts (ASVS 9.1.3): 1.2, with 1.3 preferred. */
export const TLS_MIN_VERSION = "TLSv1.2" as const;

/**
 * The TLS 1.2 methods the site's own HTTPS server accepts, strongest first (ASVS 9.1.2): forward secrecy (ECDHE) and
 * authenticated encryption (GCM or ChaCha20-Poly1305) only, so no method without forward secrecy, no CBC and no
 * SHA-1. TLS 1.3, which every current browser uses, has only strong methods and is preferred.
 */
export const TLS_CIPHERS = [
  "ECDHE-ECDSA-AES256-GCM-SHA384",
  "ECDHE-RSA-AES256-GCM-SHA384",
  "ECDHE-ECDSA-CHACHA20-POLY1305",
  "ECDHE-RSA-CHACHA20-POLY1305",
  "ECDHE-ECDSA-AES128-GCM-SHA256",
  "ECDHE-RSA-AES128-GCM-SHA256",
].join(":");

/** The certificate and private key files a live Node.js site serves HTTPS with (TLS_CERT_FILE, TLS_KEY_FILE). */
export function tlsFilesFrom(env: Record<string, string | undefined>): { cert?: string; key?: string } {
  const cert = env.TLS_CERT_FILE?.trim();
  const key = env.TLS_KEY_FILE?.trim();
  return { ...(cert ? { cert } : {}), ...(key ? { key } : {}) };
}

/**
 * The site's own HTTPS server (ASVS 9.2.2): every request, including those from the host's proxy or load balancer,
 * arrives encrypted, and plain HTTP gets no answer. Only TLS 1.2 and 1.3 with the methods above, the server's order
 * of preference winning. The certificate and key are read again every `checkEveryMs` (a minute unless set), so a
 * renewed certificate is taken without a restart; `stop` ends that check.
 */
export function secureServer(
  handler: RequestListener,
  files: { cert: string; key: string },
  options: { checkEveryMs?: number } = {},
) {
  const read = () => ({ cert: readFileSync(files.cert), key: readFileSync(files.key) });
  let current = read();
  const settings = {
    minVersion: TLS_MIN_VERSION,
    ciphers: TLS_CIPHERS,
    honorCipherOrder: true,
    ecdhCurve: "X25519:prime256v1:secp384r1",
  };
  const server = https.createServer({ ...settings, ...current }, handler);
  const timer = setInterval(() => {
    try {
      const next = read();
      if (next.cert.equals(current.cert) && next.key.equals(current.key)) return;
      server.setSecureContext({ ...settings, ...next });
      current = next;
      logEvent("tls.certificate-renewed", {});
    } catch (error) {
      // A certificate half-written while it is being renewed is tried again at the next check.
      logError("tls.certificate-not-renewed", error);
    }
  }, options.checkEveryMs ?? 60_000);
  timer.unref();
  return { server, stop: () => clearInterval(timer) };
}
