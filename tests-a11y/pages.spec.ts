import { appendFileSync, mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { PEOPLE as SIGNED_IN, stateFile } from "./global-setup";

/**
 * The accessibility check (docs/accessibility/wcag-2.2-aa.md). For each kind of person, in light and dark at a
 * phone's and a desktop's width, it follows every link it can reach from where that person starts, opens each kind
 * of page once, and checks it with axe-core against WCAG 2.2 A and AA. Every page visited and every fault found is
 * written to test-results/a11y-results.jsonl; any fault fails the check, naming the page and the fault.
 */

const PEOPLE = [
  { who: "signed out", start: ["/", "/accessibility", "/ai", "/courses"] },
  ...SIGNED_IN.map((p) => ({ who: p.who, start: ["/home", "/admin"] })),
];
const VIEWS = [
  { name: "desktop light", width: 1440, height: 900, scheme: "light" },
  { name: "desktop dark", width: 1440, height: 900, scheme: "dark" },
  { name: "phone light", width: 390, height: 844, scheme: "light" },
  { name: "phone dark", width: 390, height: 844, scheme: "dark" },
] as const;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** Links that do something, or are not pages: never followed. */
const SKIP =
  /\/api\/|\/files\/|download|export|\.(csv|pdf|png|jpe?g|svg|zip|json|xml|txt)(\?|$)|sign-?out|\/scorm\/|\/xapi\/|\/content\//i;
const MOST = 250;
/** The settings an address keeps when telling one kind of page from another: the rest (sorting, filters, a row
 * chosen) only changes what a page shows, not what it is. */
const KEEP = new Set(["stage", "tab", "view", "at"]);

/** One kind of page: the address with its ids replaced, so each kind is opened once. */
const kind = (path: string) => {
  const u = new URL(path, "http://x");
  const kept = [...u.searchParams]
    .filter(([k]) => KEEP.has(k))
    .map(([k, v]) => `${k}=${k === "at" ? ":item" : v}`);
  return (
    u.pathname
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
      .replace(/\/\d+(?=\/|$)/g, "/:n") + (kept.length ? `?${kept.sort().join("&")}` : "")
  );
};

async function linksOn(page: Page, origin: string) {
  const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).href));
  return hrefs
    .map((h) => {
      try {
        return new URL(h);
      } catch {
        return null;
      }
    })
    .filter((u): u is URL => !!u && u.origin === origin && !SKIP.test(u.pathname + u.search))
    .map((u) => u.pathname + u.search);
}

function context(browser: Browser, who: string, view: (typeof VIEWS)[number]) {
  return browser.newContext({
    viewport: { width: view.width, height: view.height },
    colorScheme: view.scheme,
    ...(who === "signed out" ? {} : { storageState: stateFile(who) }),
  });
}

for (const p of PEOPLE)
  for (const view of VIEWS)
    test(`accessibility: ${p.who}, ${view.name}`, async ({ browser, baseURL }) => {
      const ctx = await context(browser, p.who, view);
      const page = await ctx.newPage();
      page.setDefaultTimeout(15_000);
      const origin = new URL(baseURL as string).origin;
      const queue: string[] = [...p.start];
      const seen = new Set<string>();
      const faults: string[] = [];
      mkdirSync("test-results", { recursive: true });
      let visited = 0;
      while (queue.length && visited < MOST) {
        const path = queue.shift() as string;
        const k = kind(path);
        if (seen.has(k)) continue;
        seen.add(k);
        const r = await page.goto(path).catch(() => null);
        if (!r || r.status() >= 400 || new URL(page.url()).origin !== origin) continue;
        // A signed-in person who finds the sign-in page has lost their sign-in: the run would prove nothing.
        if (p.who !== "signed out")
          expect(
            await page.getByRole("button", { name: "Email me a sign-in link" }).count(),
            `${p.who} was signed out at ${path}`,
          ).toBe(0);
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
        // A page that sent this person elsewhere (sign-in, or a page they may not open) is checked where it landed.
        const landed = new URL(page.url());
        const at = kind(landed.pathname + landed.search);
        if (at !== k && seen.has(at)) continue;
        seen.add(at);
        visited++;
        const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const found = results.violations.map(
          (v) =>
            `${v.id} (${v.impact}): ${v.help} at ${v.nodes
              .map((n) => n.target.join(" "))
              .slice(0, 3)
              .join("; ")}`,
        );
        for (const f of found)
          faults.push(`${landed.pathname}${landed.search} [${p.who}, ${view.name}] ${f}`);
        appendFileSync(
          "test-results/a11y-results.jsonl",
          `${JSON.stringify({ who: p.who, view: view.name, page: landed.pathname + landed.search, faults: found })}\n`,
        );
        for (const next of await linksOn(page, origin)) if (!seen.has(kind(next))) queue.push(next);
      }
      await ctx.close();
      console.log(`${p.who}, ${view.name}: ${visited} kinds of page checked, ${faults.length} faults`);
      expect(faults, faults.join("\n")).toEqual([]);
    });
