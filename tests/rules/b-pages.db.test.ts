import { afterAll, beforeAll, describe, expect, it } from "vitest";
import routes from "~/routes";
import { hasDatabase } from "./support/database";
import { load } from "./support/pages";
import { type OwnSite, ownSite, signIn } from "./support/site";

/**
 * Area B, rule B21: every page checks who may open it before it does anything, apart from a short list of public
 * pages (docs/testing/rules.json). Every page the site has is read from its own list of pages (app/routes.ts) and
 * asked for signed out and by a learner.
 */

type Entry = { file: string; path?: string; index?: boolean; children?: Entry[] };
type Page = { file: string; address: string };

const ID = "00000000-0000-4000-8000-000000000021";
function pages(list: Entry[], base = ""): Page[] {
  return list.flatMap((r) => {
    const here = r.path ? `${base}/${r.path}`.replace(/\/+/g, "/") : base;
    const address = (here || "/").replace(/:[A-Za-z]+\??/g, ID).replace(/\*$/, "x");
    return [{ file: r.file, address }, ...pages(r.children ?? [], here)];
  });
}
const all = pages(routes as Entry[]);
const admin = all.filter((p) => p.address === "/admin" || p.address.startsWith("/admin/"));

/** Pages anyone may open signed out: signing in, the site's own notices, health, and what a browser asks for. */
const PUBLIC = new Set<string>([
  // The sign-in page itself.
  "routes/home.tsx",
  // The address hosting and monitoring ask whether the site is up.
  "routes/health.ts",
  // The public certificate check: anyone with a certificate's number can see this site issued it.
  "routes/check.tsx",
  // The accessibility statement and the statement on AI, published for anyone.
  "routes/statement.tsx",
]);

let site: OwnSite;
let learner: Awaited<ReturnType<typeof signIn>>;
let administrator: Awaited<ReturnType<typeof signIn>>;
const modules = new Map<string, Record<string, unknown>>();
beforeAll(async () => {
  if (!hasDatabase) return;
  site = await ownSite("b_pages");
  await site.person("b21-learner@rules.test");
  learner = await signIn(site, "b21-learner@rules.test");
  await site.person("b21-admin@rules.test", "admin");
  administrator = await signIn(site, "b21-admin@rules.test");
  for (const p of all)
    modules.set(p.file, await import(/* @vite-ignore */ `~/${p.file.replace(/\.tsx?$/, "")}`));
}, 120_000);
afterAll(async () => {
  await site?.close();
});

const opens = (status: number) => status === 200;
/** The site with add-ons, skins and integrations switched on, so their pages answer with their own checks. */
const everythingOn = () => ({ ...site.services, addons: true, integrations: true }) as typeof site.services;

describe.skipIf(!hasDatabase)("B21 every page checks who may open it before it does anything", () => {
  it("B21 each administration page, asked for signed out: sent to sign in", async () => {
    const wrong: string[] = [];
    for (const p of admin) {
      const m = modules.get(p.file) as { loader?: unknown };
      if (!m?.loader) continue;
      const a = await load(m as never, everythingOn(), site.request(p.address));
      if (a.status >= 300 && a.status < 400) continue;
      // An address with nothing to read answers "not found" to everyone, an administrator too: it reveals nothing.
      if (
        a.status === 404 &&
        (await load(m as never, everythingOn(), administrator.request(p.address))).status === 404
      )
        continue;
      wrong.push(`${p.file} (${a.status})`);
    }
    expect(wrong, "administration pages that did not send a signed-out visitor to sign in").toEqual([]);
  }, 120_000);
  it("B21 each administration page, asked for by a learner: refused", async () => {
    const wrong: string[] = [];
    for (const p of admin) {
      const m = modules.get(p.file) as { loader?: unknown };
      if (!m?.loader) continue;
      const a = await load(m as never, everythingOn(), learner.request(p.address));
      if (opens(a.status)) wrong.push(p.file);
    }
    expect(wrong, "administration pages a learner could open").toEqual([]);
  }, 120_000);
  it("B21 each page on the list of public pages, asked for signed out: opens", async () => {
    const wrong: string[] = [];
    for (const p of all.filter((x) => PUBLIC.has(x.file))) {
      const m = modules.get(p.file) as { loader?: unknown };
      if (!m?.loader) continue;
      const a = await load(m as never, site.services, site.request(p.address));
      if (!opens(a.status) && !(a.status >= 300 && a.status < 400)) wrong.push(`${p.file} (${a.status})`);
    }
    expect(wrong).toEqual([]);
  }, 120_000);
  it("B21 a page that is on neither list and checks nobody: the test fails, naming it", async () => {
    const open: string[] = [];
    for (const p of all.filter((x) => !admin.includes(x) && !PUBLIC.has(x.file))) {
      const m = modules.get(p.file) as { loader?: unknown };
      if (!m?.loader) continue;
      const a = await load(m as never, site.services, site.request(p.address));
      if (opens(a.status)) open.push(p.file);
    }
    expect(open, "pages that open for anyone signed out and are not on the list of public pages").toEqual([]);
  }, 120_000);
});
