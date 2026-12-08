import pkg from "../../package.json";

/**
 * The version a site runs (docs/features/updates.md). A release sets APP_VERSION when it deploys; a site installed by
 * hand from a release, on Node.js or Cloudflare, has none, so it counts as the version in its package.json, which is
 * the release it was installed from, and sees the new-version notice like any other. Only a development or test
 * server (`production` false) counts as "dev", which the update check leaves alone.
 */
/**
 * What /health shows in place of the version (ASVS 14.3.3): a mark made from the version with the key the release
 * set, which the release's own checks make the same way to see that the site runs the version they released
 * (the release script). Without the key it says nothing about the version: the same version gives a different
 * mark on every site whose key differs, and no mark can be turned back into a version. 128 bits, in hex.
 */
export async function releaseMark(key: string, version: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`kanati-release:${version}`));
  return [...new Uint8Array(mac).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function appVersionFrom(value: string | undefined, production = true): string {
  const set = value?.trim();
  if (set) return set;
  return production ? pkg.version : "dev";
}
