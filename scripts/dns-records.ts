import { promises as dns } from "node:dns";
import { isIP } from "node:net";

/**
 * The monthly check of a site's address records (ASVS 10.3.3; docs/it/hosting-checks.md). A record that points at
 * a name nobody holds any more (a deleted app, bucket or mail service) lets whoever claims that name serve pages or
 * receive mail under the site's own address. Each record is read from the DNS provider's zone file export, or looked
 * up by name, and every name it points at is asked of the real DNS.
 */

export type DnsRecord = { name: string; type: string; value: string };
export type Verdict = "ok" | "check" | "remove";
export type Checked = { record: DnsRecord; verdict: Verdict; reason: string };

const noDot = (s: string) => s.replace(/\.$/, "").toLowerCase();

/**
 * Reads a zone file in the standard (RFC 1035) form every DNS provider exports: $ORIGIN, $TTL, "@", names relative
 * to the origin, optional TTL and class, comments after ";", and records spread over lines in brackets.
 */
export function parseZoneFile(text: string): DnsRecord[] {
  let origin = "";
  let last = "";
  const records: DnsRecord[] = [];
  // Join bracketed records onto one line; drop comments (outside quotes).
  const lines: string[] = [];
  let open = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;(?=(?:[^"]*"[^"]*")*[^"]*$).*$/, "");
    if (open) {
      open += ` ${line}`;
      if (line.includes(")")) {
        lines.push(open.replace(/[()]/g, " "));
        open = "";
      }
      continue;
    }
    if (line.includes("(") && !line.includes(")")) {
      open = line;
      continue;
    }
    lines.push(line.replace(/[()]/g, " "));
  }
  for (const line of lines) {
    if (!line.trim()) continue;
    const startsBlank = /^\s/.test(line);
    const parts = line.trim().split(/\s+/);
    if (parts[0] === "$ORIGIN") {
      origin = noDot(parts[1] ?? "");
      continue;
    }
    if (parts[0]?.startsWith("$")) continue;
    let name = startsBlank ? last : (parts.shift() ?? "");
    if (!startsBlank) {
      if (name === "@") name = origin;
      else if (!name.endsWith(".")) name = origin ? `${name}.${origin}` : name;
      name = noDot(name);
      last = name;
    }
    while (parts.length && (/^\d+$/.test(parts[0] ?? "") || /^(IN|CH|HS)$/i.test(parts[0] ?? "")))
      parts.shift();
    const type = (parts.shift() ?? "").toUpperCase();
    if (!type) continue;
    let value = parts.join(" ");
    if (type === "MX") value = noDot(parts[1] ?? "");
    else if (type === "SRV") value = noDot(parts[3] ?? "");
    else if (["CNAME", "NS", "DNAME", "PTR"].includes(type)) value = noDot(parts[0] ?? "");
    records.push({ name, type, value });
  }
  return records;
}

const PRIVATE_V4 = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^0\./,
];

function isPrivate(address: string): boolean {
  if (isIP(address) === 4) return PRIVATE_V4.some((r) => r.test(address));
  const a = address.toLowerCase();
  return a === "::1" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80");
}

/** "missing" when the name does not exist at all, "empty" when it exists with no address, else "found". */
async function lookUp(name: string): Promise<"found" | "missing" | "empty"> {
  const tries = await Promise.allSettled([dns.resolve4(name), dns.resolve6(name), dns.resolveCname(name)]);
  if (tries.some((t) => t.status === "fulfilled" && t.value.length > 0)) return "found";
  const codes = tries.map((t) =>
    t.status === "rejected" ? (t.reason as NodeJS.ErrnoException).code : "EMPTY",
  );
  if (codes.every((c) => c === "ENOTFOUND")) return "missing";
  if (codes.some((c) => c === "ESERVFAIL" || c === "ETIMEOUT" || c === "ECONNREFUSED"))
    throw new Error(`DNS could not answer for ${name} (${codes.join(", ")}).`);
  return "empty";
}

/** Checks every record: names it points at must exist, and every address is listed for the owner to confirm. */
export async function checkRecords(records: DnsRecord[]): Promise<Checked[]> {
  const out: Checked[] = [];
  for (const record of records) {
    const { type, value } = record;
    if (["CNAME", "MX", "NS", "SRV", "DNAME"].includes(type)) {
      if (!value || value === ".") {
        out.push({ record, verdict: "ok", reason: "Points at no name, on purpose." });
        continue;
      }
      const found = await lookUp(value);
      if (found === "missing")
        out.push({
          record,
          verdict: "remove",
          reason: `${value} does not exist, so whoever registers or claims it would take over ${record.name}. Remove this record (or point it at a name the organisation holds).`,
        });
      else if (found === "empty")
        out.push({
          record,
          verdict: "check",
          reason: `${value} exists but has no address: check the service it belonged to is still the organisation's.`,
        });
      else out.push({ record, verdict: "ok", reason: `${value} exists.` });
    } else if (type === "A" || type === "AAAA") {
      out.push(
        isPrivate(value)
          ? {
              record,
              verdict: "check",
              reason: `${value} is a private address, which public records should not hold: remove it unless it is meant to be there.`,
            }
          : {
              record,
              verdict: "check",
              reason: `Confirm ${value} is still the organisation's own server or service: an address given back to a cloud provider can be given to someone else.`,
            },
      );
    } else out.push({ record, verdict: "ok", reason: "Points at no other name." });
  }
  return out;
}

/** Records for names looked up in the public DNS, for when no zone file export is to hand. */
export async function recordsForNames(names: string[]): Promise<DnsRecord[]> {
  const out: DnsRecord[] = [];
  for (const raw of names) {
    const name = noDot(raw);
    const cname = await dns.resolveCname(name).catch(() => [] as string[]);
    if (cname.length > 0) {
      for (const c of cname) out.push({ name, type: "CNAME", value: noDot(c) });
      continue;
    }
    const v4 = await dns.resolve4(name).catch(() => [] as string[]);
    const v6 = await dns.resolve6(name).catch(() => [] as string[]);
    for (const a of v4) out.push({ name, type: "A", value: a });
    for (const a of v6) out.push({ name, type: "AAAA", value: a });
  }
  return out;
}
