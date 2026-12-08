/**
 * Which addresses a webhook may be sent to (decision 45): names and IP addresses on the public internet only. Used
 * when an address is saved, and again at every send on the addresses its name leads to, so a webhook can't be used
 * to reach this computer, the hosting's private network or a cloud provider's metadata service (OWASP API7, server
 * side request forgery). Plain functions, the same on Cloudflare and Node.js.
 */

/** Why a host can't be sent to: this computer, or a private, link-local, reserved or internal one. */
export type HostProblem = "loopback" | "private" | "internal-name";

/** Names that only mean something inside a network, or always mean this computer. */
const INTERNAL_NAMES = /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa|localdomain)$/;
/** Cloud providers' metadata services by name. */
const METADATA_NAMES = new Set([
  "metadata",
  "metadata.google.internal",
  "instance-data",
  "metadata.azure.com",
]);

function v4Parts(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p >= 0 && p <= 255) ? parts : null;
}

/** For an IPv4 address: loopback, private (any range not on the public internet), or null when public. */
function v4Problem(p: number[]): HostProblem | null {
  const [a = 0, b = 0, c = 0] = p;
  if (a === 127) return "loopback";
  if (
    a === 0 || // "this network"
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) || // shared address space (carrier-grade NAT)
    (a === 169 && b === 254) || // link-local, including 169.254.169.254, the metadata service
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) || // protocol assignments
    (a === 192 && b === 0 && c === 2) || // documentation
    (a === 192 && b === 88 && c === 99) || // 6to4 relay
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // documentation
    (a === 203 && b === 0 && c === 113) || // documentation
    a >= 224 // multicast, reserved and broadcast
  )
    return "private";
  return null;
}

/** An IPv6 address as eight 16-bit numbers, or null. Accepts the :: shorthand and a dotted IPv4 tail. */
function v6Groups(raw: string): number[] | null {
  let ip = raw.toLowerCase();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  if (!/^[0-9a-f:.]+$/.test(ip) || !ip.includes(":")) return null;
  const lastColon = ip.lastIndexOf(":");
  const last = ip.slice(lastColon + 1);
  if (last.includes(".")) {
    const v4 = v4Parts(last);
    if (!v4) return null;
    const [p = 0, q = 0, r = 0, s = 0] = v4;
    ip = `${ip.slice(0, lastColon + 1)}${((p << 8) | q).toString(16)}:${((r << 8) | s).toString(16)}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const read = (s: string) => (s === "" ? [] : s.split(":"));
  const head = read(halves[0] ?? "");
  const rest = halves.length === 2 ? read(halves[1] ?? "") : [];
  if ([...head, ...rest].some((w) => !/^[0-9a-f]{1,4}$/.test(w))) return null;
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const hex = (w: string) => Number.parseInt(w, 16);
  return [
    ...head.map(hex),
    ...new Array<number>(halves.length === 2 ? missing : 0).fill(0),
    ...rest.map(hex),
  ];
}

/** For an IPv6 address: loopback, private, or null when public. IPv4 addresses inside one are checked as IPv4. */
function v6Problem(g: number[]): HostProblem | null {
  const [a = 0, b = 0, , , , f = 0, x = 0, y = 0] = g;
  const v4 = [x >> 8, x & 255, y >> 8, y & 255];
  if (g.slice(0, 7).every((n) => n === 0) && y === 1) return "loopback"; // ::1
  if (g.every((n) => n === 0)) return "private"; // ::
  if (g.slice(0, 5).every((n) => n === 0) && f === 0xffff) return v4Problem(v4); // ::ffff:a.b.c.d
  if (g.slice(0, 6).every((n) => n === 0)) return "private"; // the old IPv4-compatible form
  if (a === 0x64 && b === 0xff9b) return v4Problem(v4); // NAT64
  if ((a & 0xfe00) === 0xfc00) return "private"; // unique local, including AWS's fd00:ec2::254
  if ((a & 0xffc0) === 0xfe80) return "private"; // link-local
  if ((a & 0xffc0) === 0xfec0) return "private"; // old site-local
  if ((a & 0xff00) === 0xff00) return "private"; // multicast
  if (a === 0x2001 && b === 0x0db8) return "private"; // documentation
  if (a === 0x0100 && g.slice(1, 4).every((n) => n === 0)) return "private"; // discard
  const c = g[2] ?? 0;
  if (a === 0x2002) return v4Problem([b >> 8, b & 255, c >> 8, c & 255]); // 6to4
  return null;
}

/** True for text that is an IP address (either kind), as a URL's host gives it. */
export const isIpAddress = (host: string) => v4Parts(host) !== null || v6Groups(host) !== null;

/** Why an IP address can't be sent to, or null when it is on the public internet. Anything unreadable is refused. */
export function addressProblem(ip: string): HostProblem | null {
  const v4 = v4Parts(ip);
  if (v4) return v4Problem(v4);
  const v6 = v6Groups(ip);
  if (v6) return v6Problem(v6);
  return "private";
}

/**
 * Why a URL's host can't be sent to, before it is looked up: an IP address that isn't public, or a name that only
 * means something inside a network (localhost, .local, .internal, a metadata service's name, a name without a dot).
 * Null for a public address or an ordinary public name, which is then checked again once looked up.
 */
export function hostProblem(rawHost: string): HostProblem | null {
  const host = rawHost.toLowerCase().replace(/\.$/, "");
  if (isIpAddress(host)) return addressProblem(host);
  if (host === "localhost" || host.endsWith(".localhost")) return "loopback";
  if (METADATA_NAMES.has(host) || INTERNAL_NAMES.test(host) || !host.includes(".")) return "internal-name";
  return null;
}
