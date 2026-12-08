import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { shotPath } from "../app/config/guides";
import { guides } from "../app/guides";
import { integrationGuides } from "../app/integrations/guides";
import { integrationsOn } from "../app/integrations/switch";
import { HELP_REQUEST_MS } from "../app/server/form-timing";
import { connectClaudeApp } from "./claude";
import { sql } from "./db";
import { signedIn } from "./helpers";
import { ADMIN, LEAD, LEARNER, REVIEWER } from "./seed";

// The Northfield sample's pictures: not taken on the demo data (SCREENS_DATA=demo, 03-website.spec.ts).

/** Waits, when the page carries a form-timing stamp, until it has been open as long as a person takes to write. */
async function atPersonSpeed(page: Page) {
  const stamp = await page
    .locator('input[name="_drawn"]')
    .first()
    .inputValue({ timeout: 200 })
    .catch(() => "");
  const drawn = Number(stamp.split(".")[0]);
  if (!drawn) return;
  await expect.poll(() => Date.now() - drawn, { intervals: [100] }).toBeGreaterThan(HELP_REQUEST_MS + 100);
}

test.skip(process.env.SCREENS_DATA === "demo", "These pictures use the Northfield sample.");

/**
 * Every how-to, carried out step by step on the sample academy (AN2), taking each step's picture (AN3).
 * A failure names the guide and the step, so the guide is fixed with the change that broke it.
 *
 * The Integrations package's how-tos (app/integrations/guides.ts) are carried out in a run of their own with the
 * package switched on (KANATI_INTEGRATIONS=on npm run screens -- guides.spec.ts), and the core ones only with it
 * off, so no core guide's picture shows the package.
 */
const packageOn = integrationsOn(process.env.KANATI_INTEGRATIONS);

test.describe.configure({ mode: "serial" });
mkdirSync("public/guide-pictures", { recursive: true });

async function place(path: string) {
  let out = path;
  for (const m of path.matchAll(/\{course:([^}]+)\}/g)) {
    const [c] = await sql<{ id: string }>(`select id from courses where title = $1`, [m[1]]);
    if (!c) throw new Error(`No sample course called "${m[1]}"`);
    out = out.replace(m[0], c.id);
  }
  return out;
}

const target = (page: Page | Locator, t: { role: string; name: string }) =>
  page.getByRole(t.role as Parameters<Page["getByRole"]>[0], { name: t.name, exact: true }).first();

/**
 * Presses a control as a person would. A kind the Design screen's add bar has folded into its More, at the guides'
 * width, is chosen from there, as the guide's words say ("under **More** if the window is narrow"). A control whose
 * name carries a count after the words the guide gives (a menu link's "1 waiting") is found by those words.
 */
async function press(page: Page, scope: Page | Locator, t: { role: string; name: string }) {
  const shown = target(scope, t);
  const visible = await shown
    .waitFor({ state: "visible", timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  if (visible) return shown.click();
  const starts = new RegExp(`^${t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
  const more = page.locator("#palette-more");
  if (t.role === "button" && (await more.isVisible())) {
    await more.click();
    return page.locator(".b-pmenu").getByRole("button", { name: starts }).first().click();
  }
  return scope
    .getByRole(t.role as Parameters<Page["getByRole"]>[0], { name: starts })
    .first()
    .click();
}

/** How-tos that start with Claude connected, as their reader has done it in the how-to before. */
const CLAUDE_CONNECTED = new Set(["AUT-AIS-HT-02"]);

for (const g of (packageOn ? integrationGuides : guides).filter((x) => x.kind === "howto")) {
  test(`${g.id} ${g.title}`, async ({ browser }) => {
    // Every guide starts with Claude connections off, as on a new site: the authors' guide switches them on, and
    // the administrators' guide sets them up from off.
    await sql(`update settings set value = value || '{"on":false}' where key = 'claude'`);
    // A how-to that starts with Claude already connected (the step before it, AUT-AIS-HT-01, is done in the
    // person's own Claude, which the pictures cannot reach): connections on and the person's Claude app connected.
    // Every other how-to starts with no Claude app connected, as on a new site.
    await sql(`delete from oauth_refresh_token where client_id = 'screens-claude-app'`);
    await sql(`delete from oauth_consent where client_id = 'screens-claude-app'`);
    if (CLAUDE_CONNECTED.has(g.id)) {
      await sql(`update settings set value = value || '{"on":true}' where key = 'claude'`);
      const [me] = await sql<{ id: string }>(`select id from "user" where email = $1`, [ADMIN.email]);
      await connectClaudeApp(me?.id as string);
    }
    // Every guide starts with only the sample academy's own privacy notice published: the guide that publishes the
    // terms of use would otherwise send the next guide's account to accept them first, whenever its press has
    // landed before that guide ends.
    await sql(`delete from policy_versions where not (doc = 'privacy' and version = 1)`);
    const account = { learner: LEARNER, admin: ADMIN, lead: LEAD, reviewer: REVIEWER }[g.as];
    const { context, page } = await signedIn(browser, account.email, {
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      // Each picture is of the screen at rest: a panel that slides open is shown open, not on its way.
      reducedMotion: "reduce",
    });
    for (const [i, s] of g.steps.entries()) {
      await test.step(`${g.id} step ${i + 1}: ${s.say}`, async () => {
        const scope = s.within
          ? page.getByRole(s.within.role, { name: s.within.name, exact: true }).first()
          : page;
        for (const a of s.do) {
          if ("go" in a) {
            // Wait for the page to be fully ready, as a person would, before acting on it.
            await page.goto(await place(a.go), { waitUntil: "networkidle" });
          } else if ("click" in a) {
            // A form that must come at a person's speed is sent no sooner than a person could (app/server/form-timing.ts).
            await atPersonSpeed(page);
            await press(page, scope, a.click);
          } else if ("fill" in a)
            await scope.getByLabel(a.fill.label, { exact: true }).first().fill(a.fill.value);
          else if ("check" in a) await scope.getByLabel(a.check.label, { exact: true }).first().check();
          else if ("choose" in a)
            await scope.getByLabel(a.choose.label, { exact: true }).first().selectOption(a.choose.option);
          else if ("upload" in a)
            await page
              .getByLabel(a.upload.label, { exact: true })
              .first()
              .setInputFiles(`tests-screens/files/${a.upload.file}`);
        }
        // A press that loads a page (Apply on a filter) has finished before the next step, as a person waits for
        // the new page before going on: the step's own check may also be true of the page before (LED-RPT-HT-01).
        if (s.do.some((a) => "click" in a)) await page.waitForLoadState("networkidle");
        if (s.see) {
          // The words as a person sees them: a copy drawn only at another width (hidden here) does not count.
          const seen =
            "text" in s.see
              ? page.getByText(s.see.text).locator("visible=true").first()
              : target(page, s.see);
          await expect(seen, `${g.id} step ${i + 1}: should show ${JSON.stringify(s.see)}`).toBeVisible();
        }
        if (s.shot) {
          await page.waitForLoadState("networkidle");
          // A panel opened by the step may still be fetching what it shows: the picture waits for it.
          await expect(page.getByRole("status").filter({ hasText: /^Loading/ })).toHaveCount(0);
          await page.screenshot({ path: `public${shotPath(g.id, i + 1)}`, type: "jpeg", quality: 80 });
        }
      });
    }
    await context.close();
  });
}
