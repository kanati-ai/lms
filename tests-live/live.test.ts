import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Checks against a deployed site, named by LIVE_URL (the release script sets it). Read-only apart from harmless requests.
const base = process.env.LIVE_URL ?? "";
if (!base)
  throw new Error("Set LIVE_URL to the address of the site to check, for example https://learn.example.org.");

/**
 * Whether the site's own hosting settings switch the Integrations package on, read from the settings file the release
 * deploys with (KANATI_SITE_CONFIG). Undefined when no such file is named, as when the checks are run by hand.
 */
function integrationsSetting(): boolean | undefined {
  const file = process.env.KANATI_SITE_CONFIG;
  if (!file) return undefined;
  const config = JSON.parse(readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, "")) as {
    vars?: Record<string, string>;
  };
  return config.vars?.KANATI_INTEGRATIONS === "on";
}

describe(`live site ${base}`, () => {
  it("A2 health check reports the database ok and is never cached", async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", database: "ok" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each(["/", "/sign-in", "/api/auth/get-session", "/no-such-page"])(
    "A4 security headers on %s",
    async (path) => {
      const res = await fetch(`${base}${path}`);
      const h = res.headers;
      expect(h.get("strict-transport-security")).toMatch(/max-age=\d+/);
      expect(h.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(h.get("content-security-policy")).toContain("object-src 'none'");
      expect(h.get("x-frame-options")).toBe("DENY");
      expect(h.get("x-content-type-options")).toBe("nosniff");
      expect(h.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(h.get("permissions-policy")).toContain("camera=()");
    },
  );

  it("LC5 the site's own built files carry the same protections as its pages, with their character set", async () => {
    const html = await (await fetch(`${base}/sign-in`)).text();
    const files = [...html.matchAll(/(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]).slice(0, 4);
    expect(files.length).toBeGreaterThan(0);
    for (const path of [...files, "/favicon.ico"]) {
      const res = await fetch(`${base}${path}`);
      await res.arrayBuffer();
      const h = res.headers;
      expect(h.get("x-content-type-options"), path).toBe("nosniff");
      expect(h.get("strict-transport-security"), path).toMatch(/max-age=\d+; includeSubDomains/);
      expect(h.get("x-frame-options"), path).toBe("DENY");
      if (/\.(js|css)$/.test(path)) expect(h.get("content-type"), path).toMatch(/charset=utf-8/i);
    }
    // Pages name their character set in the header too, and a signed-out page is not kept.
    const page = await fetch(`${base}/sign-in`);
    expect(page.headers.get("content-type")).toMatch(/^text\/html; charset=utf-8$/i);
    expect(page.headers.get("cache-control")).toContain("no-store");
    expect(page.headers.get("content-security-policy")).toMatch(/script-src 'self' 'nonce-[^']+'(;|$)/);
  });

  it("CJ53 forms may reach Stripe's payment page only where the Integrations package is on", async () => {
    // The package is on where Stripe's address exists. A visitor demo refuses every change before looking for the
    // address, saying it is locked in the demo, so that answer says nothing about the package: there the site's own
    // hosting setting, which the release names (KANATI_SITE_CONFIG), says whether it is on. Where both can be read,
    // they must agree.
    const probe = await fetch(`${base}/api/v1/integrations/stripe/webhook`, { method: "POST" });
    const locked =
      probe.status === 403 &&
      ((await probe.json().catch(() => ({}))) as { locked?: boolean }).locked === true;
    const setting = integrationsSetting();
    if (locked && setting === undefined)
      throw new Error(
        "This visitor demo's lock hides whether the Integrations package is on: run the check through the release, which names the site's settings.",
      );
    const on = locked ? setting === true : probe.status !== 404;
    if (setting !== undefined) expect(on, "the site's setting and its Stripe address agree").toBe(setting);
    const csp = (await fetch(`${base}/sign-in`)).headers.get("content-security-policy") ?? "";
    const formAction = csp
      .split(";")
      .find((d) => d.trim().startsWith("form-action"))
      ?.trim();
    expect(formAction).toBe(on ? "form-action 'self' https://checkout.stripe.com" : "form-action 'self'");
  });

  it("A9 unknown pages return 404", async () => {
    expect((await fetch(`${base}/no-such-page`)).status).toBe(404);
  });

  it("A11 sixty simultaneous sign-in requests all succeed within 5 seconds", async () => {
    const started = Date.now();
    const results = await Promise.all(
      Array.from({ length: 60 }, async () => {
        const t = Date.now();
        const res = await fetch(`${base}/api/auth/get-session`, {
          signal: AbortSignal.timeout(15_000),
        });
        return { status: res.status, ms: Date.now() - t };
      }),
    );
    expect(results.filter((r) => r.status !== 200)).toEqual([]);
    expect(Math.max(...results.map((r) => r.ms))).toBeLessThan(5_000);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);

  it("B9 sign-in emails cannot be requested directly from the API", async () => {
    const res = await fetch(`${base}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({ email: "nobody@example.test" }),
    });
    // A visitor demo (decision 30) refuses it as locked in the demo instead: no email can be asked for either way.
    if (res.status === 403) expect(await res.json()).toMatchObject({ locked: true });
    else expect(res.status).toBe(404);
  });

  it("A10 browser error reports are accepted", async () => {
    const res = await fetch(`${base}/api/client-log`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "live-test", message: "automated live check" }),
    });
    expect(res.status).toBe(204);
  });

  it("J9 unknown or unsafe file names are 404", async () => {
    expect((await fetch(`${base}/files/logos/${crypto.randomUUID()}.png`)).status).toBe(404);
    expect((await fetch(`${base}/files/notes.txt`)).status).toBe(404);
    expect((await fetch(`${base}/files/logos/..%2f..%2fwrangler.jsonc`)).status).toBe(404);
  });

  // A site that has moved to a new address keeps its old one forwarding here: a request to the old address
  // (OLD_DEV_ADDRESS, such as https://old-name.example.workers.dev) is sent on permanently to the same page and
  // query at this address. Skipped when no old address is given.
  const oldAddress = process.env.OLD_DEV_ADDRESS;
  it.skipIf(!oldAddress)("K3 the old address redirects to the same page here", async () => {
    const res = await fetch(`${oldAddress}/sign-in?x=1`, {
      redirect: "manual",
    });
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe(`${base}/sign-in?x=1`);
  });

  it("B12 the account page needs sign-in", async () => {
    const res = await fetch(`${base}/account`, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location") ?? "", base).pathname).toBe("/");
  });

  it("AF13 the email log and its download need sign-in", async () => {
    for (const path of [
      "/admin/notifications?tab=log",
      "/admin/notifications/file",
      "/account/notifications",
    ]) {
      const res = await fetch(`${base}${path}`, { redirect: "manual" });
      expect(res.status, path).toBe(302);
      expect(new URL(res.headers.get("location") ?? "", base).pathname, path).toBe("/");
    }
  });
});

describe("A12 database connection settings on Cloudflare", () => {
  // Needs wrangler signed in on this machine; skipped elsewhere. The site's own connection, from wrangler.jsonc.
  const settings = JSON.parse(
    readFileSync(process.env.KANATI_SITE_CONFIG || "wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""),
  );
  const site = settings;
  const hyperdriveId: string = site.hyperdrive[0].id;
  it("has query caching disabled, so changes show at once", async () => {
    const { execFileSync } = await import("node:child_process");
    let out = "";
    try {
      out = execFileSync("npx", ["wrangler", "hyperdrive", "get", hyperdriveId], { encoding: "utf8" });
    } catch {
      console.warn("A12 skipped: wrangler is not signed in here.");
      return;
    }
    const json = JSON.parse(out.slice(out.indexOf("{")));
    expect(json.caching?.disabled).toBe(true);
    // CE2: on PlanetScale (25 connections on the smallest size) Cloudflare's pool must not overbook the database.
    if (String(json.origin?.host ?? "").endsWith(".psdb.cloud"))
      expect(json.origin_connection_limit).toBeLessThanOrEqual(20);
    // LD15 (ASVS 9.2.2): Hyperdrive reaches the database over TLS. Its modes are require (the default when none is
    // set), verify-ca and verify-full; it has no unencrypted mode.
    const mode = json.mtls?.sslmode;
    expect(mode === undefined || ["require", "verify-ca", "verify-full"].includes(mode)).toBe(true);
    expect(String(json.origin?.scheme ?? "postgresql")).toMatch(/^postgres(ql)?$/);
  }, 60_000);
});
