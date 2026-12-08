import { addressProblem, type HostProblem, hostProblem, isIpAddress } from "./addresses";

/**
 * Sending one message to a receiver (decision 45). The site's host gives the sender: on Node.js one that looks the
 * name up, checks every address and connects only to an address it checked (node-send.server.ts); on Cloudflare,
 * and wherever no other is given, this one, which looks the name up over DNS-over-HTTPS, refuses it if any address
 * isn't public, then uses fetch. Both follow no redirects, give up after the timeout, and read no more than a little
 * of the answer, which is then ignored.
 */

export type SendRequest = { url: string; headers: Record<string, string>; body: string };
export type SendOptions = {
  /** True only while the site's own address is on this computer: a stand-in receiver there may be used. */
  allowLocal: boolean;
  timeoutMs: number;
  maxBytes: number;
};
export type SendResult =
  | { kind: "answered"; code: number; ms: number }
  /** Not sent: the name leads to an address that isn't public, or to none. */
  | { kind: "refused"; why: HostProblem | "not-found"; ms: number }
  | { kind: "timeout"; ms: number }
  | { kind: "unreachable"; ms: number };
export type Sender = (req: SendRequest, o: SendOptions) => Promise<SendResult>;

/** Looks a name up: its IPv4 and IPv6 addresses, an empty list when it has none, or null when it can't be asked. */
export type Resolver = (host: string) => Promise<string[] | null>;

export const DOH_URL = "https://cloudflare-dns.com/dns-query";

/**
 * Where DNS is asked: Cloudflare's service, or, for the automated tests only, a stand-in on this computer
 * (WEBHOOKS_TEST_DNS_URL), honoured only when it is a localhost address, so a live site can never be pointed elsewhere.
 */
function dohBase(): string {
  const raw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.WEBHOOKS_TEST_DNS_URL;
  if (!raw) return DOH_URL;
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && hostProblem(u.hostname) === "loopback") return `${u.origin}${u.pathname}`;
  } catch {
    // An unreadable address is ignored.
  }
  return DOH_URL;
}

/** A name's A and AAAA records over DNS-over-HTTPS (Cloudflare's JSON form). */
export const dohResolve: Resolver = async (host) => {
  const out: string[] = [];
  for (const type of ["A", "AAAA"] as const) {
    try {
      const res = await fetch(`${dohBase()}?${new URLSearchParams({ name: host, type })}`, {
        headers: { accept: "application/dns-json" },
        redirect: "manual",
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { Status?: number; Answer?: { type?: number; data?: string }[] };
      // 3 is "no such name" (RFC 1035): an answer with no addresses.
      if (body.Status === 3) continue;
      if (body.Status !== 0) return null;
      for (const a of body.Answer ?? [])
        if ((a.type === 1 || a.type === 28) && typeof a.data === "string") out.push(a.data);
    } catch {
      return null;
    }
  }
  return out;
};

/**
 * Checks where a URL leads before anything is sent: refused when its host, or any address its name has, isn't on
 * the public internet. Null when it may be sent to.
 */
export async function checkDestination(
  url: URL,
  o: { allowLocal: boolean },
  resolve: Resolver,
): Promise<{ why: HostProblem | "not-found" } | { unreachable: true } | null> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const first = hostProblem(host);
  if (first === "loopback" && o.allowLocal) return null;
  if (first) return { why: first };
  if (isIpAddress(host)) return null;
  const found = await resolve(host);
  if (found === null) return { unreachable: true };
  if (found.length === 0) return { why: "not-found" };
  for (const ip of found) {
    const p = addressProblem(ip);
    if (p && !(p === "loopback" && o.allowLocal)) return { why: p };
  }
  return null;
}

/** Reads at most `max` bytes of an answer, then stops; what is read is thrown away. */
async function drain(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) return;
  let read = 0;
  try {
    while (read < max) {
      const { done, value } = await reader.read();
      if (done) return;
      read += value?.byteLength ?? 0;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** The sender for Cloudflare, and for any host that gives none: a DNS-over-HTTPS check, then fetch. */
export function fetchSender(resolve: Resolver = dohResolve): Sender {
  return async (req, o) => {
    const started = Date.now();
    const ms = () => Date.now() - started;
    const url = new URL(req.url);
    const checked = await checkDestination(url, o, resolve);
    if (checked && "why" in checked) return { kind: "refused", why: checked.why, ms: ms() };
    if (checked) return { kind: "unreachable", ms: ms() };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), o.timeoutMs);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: req.headers,
        body: req.body,
        redirect: "manual",
        signal: abort.signal,
      });
      // The answer's code is what counts; a body that stalls is cut off by the timeout.
      await drain(res, o.maxBytes).catch(() => undefined);
      return { kind: "answered", code: res.status, ms: ms() };
    } catch {
      return abort.signal.aborted ? { kind: "timeout", ms: ms() } : { kind: "unreachable", ms: ms() };
    } finally {
      clearTimeout(timer);
    }
  };
}
