import { sql } from "drizzle-orm";
import type { Database } from "~/server/db";
import { recordSecurityEvent } from "~/server/security-alerts.server";

/**
 * Counts a request (or `amount` things it carries, such as statements) against a fixed window and says whether it
 * is within the limit. A single atomic statement, so concurrent requests cannot slip past the count.
 */
export async function withinLimit(
  db: Database,
  key: string,
  max: number,
  windowSeconds: number,
  amount = 1,
): Promise<boolean> {
  const result = await db.execute<{ count: number }>(sql`
    insert into request_limits (key, window_start, count) values (${key}, now(), ${amount})
    on conflict (key) do update set
      count = case when request_limits.window_start < now() - make_interval(secs => ${windowSeconds})
                   then ${amount} else request_limits.count + ${amount} end,
      window_start = case when request_limits.window_start < now() - make_interval(secs => ${windowSeconds})
                   then now() else request_limits.window_start end
    returning count`);
  const count = Number(result.rows[0]?.count ?? 0);
  // The first request past the limit in each window is a security event (docs/it/logs-and-alerts.md): recorded with
  // the limit's name, never its key's value, and counted towards the "Limits reached" alert. Once per window, so a
  // flood of refused requests costs no more than one record.
  if (count > max && count - amount <= max)
    await recordSecurityEvent(db, { kind: "limit.reached", reason: `limit: ${limitName(key)}` }, {});
  return count <= max;
}

/** A limit's name without the person, network or connection it counts: the part of its key before the first colon. */
export function limitName(key: string): string {
  return (key.split(":")[0] ?? "").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "unnamed";
}

/** The key every request without a known address shares, so the limits still apply to it (security review M7). */
export const UNKNOWN_ADDRESS = "unknown";

/**
 * The client's address, from the one header the site trusts: cf-connecting-ip. Cloudflare sets it on every request
 * and replaces any copy the visitor sent; the Node.js server (server/hardening.ts) does the same, filling it from the
 * connection or from the proxy named in TRUST_PROXY. Without it, the request counts under one shared key rather than
 * escaping the limits. An IPv6 address counts by its first four groups (its network), since one connection is given
 * a whole block of addresses and could otherwise use a new one for every request (security review M11).
 */
export function clientAddress(request: Request): string {
  const raw = request.headers.get("cf-connecting-ip")?.trim().toLowerCase() ?? "";
  if (!raw || raw.length > 45 || !/^[0-9a-f.:]+$/.test(raw)) return UNKNOWN_ADDRESS;
  // An IPv4 address written the IPv6 way (as a dual-stack server reports it) counts as itself.
  const ip = raw.startsWith("::ffff:") && raw.includes(".") ? raw.slice(7) : raw;
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.toLowerCase().split("::");
  const groups = [...head.split(":").filter(Boolean)];
  const fill = 8 - groups.length - tail.split(":").filter(Boolean).length;
  for (let i = 0; i < fill; i++) groups.push("0");
  groups.push(...tail.split(":").filter(Boolean));
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** A limit's key without the email address or network in plain text: kind plus a SHA-256 of the value. */
export async function limitKey(kind: string, value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return `${kind}:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Counts that have run out are deleted, so the table holds only the last day's requests. */
export async function pruneLimits(db: Database) {
  await db.execute(sql`delete from request_limits where window_start < now() - interval '1 day'`);
}
