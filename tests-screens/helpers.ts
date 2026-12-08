import { readFileSync } from "node:fs";
import { type Browser, expect, type Page } from "@playwright/test";
import { screensOutbox } from "../playwright.screens.config";
import { passCheck } from "../tests-e2e/check";
import { sql } from "./db";

export const OUT = "docs/marketing-screens";

/** The site secret the pictures' and guides' site runs with (playwright.screens.config.ts). */
const SCREENS_SECRET = "screens-secret-that-is-long-enough-0123456789"; // gitleaks:allow (test-only value)

/** The website's pictures: a laptop-sized window, saved about 2,000 pixels wide. */
export const WEB = { viewport: { width: 1440, height: 1050 }, deviceScaleFactor: 2000 / 1440 };

/** The last email sent to an address, from the outbox. */
export function lastEmail(address: string) {
  return readFileSync(screensOutbox, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; subject: string; text: string; html: string })
    .filter((e) => e.to === address)
    .at(-1);
}

/** A made-up academy's look, set through Site and branding as an administrator would. */
export type Academy = {
  name: string;
  /** The ready-made main colour to pick, by its name on the page; empty keeps Kanati's own blue. */
  colour: "Green" | "Navy" | "Copper" | "";
  /** A PNG of the academy's logo. */
  logo: string;
  /** A landscape PNG for behind the sign-in card, or null for none. */
  picture?: string | null;
  welcome?: { heading: string; body: string };
};

/** Draws an SVG file as a PNG at its own size (twice over for the logo), with a see-through background. */
export async function svgToPng(browser: Browser, svgFile: string, pngFile: string, scale = 1) {
  const svg = readFileSync(svgFile, "utf8");
  const draw = await browser.newPage({ deviceScaleFactor: scale });
  await draw.setContent(
    `<body style="margin:0;background:transparent"><div id="art" style="display:inline-block;line-height:0">${svg}</div></body>`,
  );
  await draw.locator("#art").screenshot({ path: pngFile, omitBackground: true });
  await draw.close();
  return pngFile;
}

/** The sample academy's logo, drawn here: a green round with a gold peak. */
export async function northfieldLogo(browser: Browser) {
  const draw = await browser.newPage({ deviceScaleFactor: 2 });
  await draw.setContent(`<div id="logo" style="display:inline-flex;align-items:center;gap:14px;padding:8px 14px;font-family:Georgia,serif;background:transparent">
    <svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="21" fill="#1F5F4A"/><path d="M12 30 L22 12 L32 30 Z" fill="#F2C14E"/></svg>
    </div>`);
  await draw.locator("#logo").screenshot({ path: "/tmp/northfield-logo.png", omitBackground: true });
  await draw.close();
  return "/tmp/northfield-logo.png";
}

/** Sets an academy's name, logo, main colour and sign-in page on Site and branding, through its Changes panel. */
export async function brandAcademy(page: Page, a: Academy) {
  await page.goto("/admin/settings");
  const form = page.locator("[data-settings-form]");
  await form.getByLabel("Site name", { exact: true }).fill(a.name);
  await form.locator('input[type="file"][name="logo"]').setInputFiles(a.logo);
  await form.getByLabel("Logo description", { exact: true }).fill(a.name);
  if (a.colour) await form.locator(`[data-ready-colour="${a.colour}"]`).click();
  if (a.picture) await form.locator('input[type="file"][name="picture"]').setInputFiles(a.picture);
  else if (
    a.picture === null &&
    (await form.getByRole("button", { name: "Remove the background picture" }).count())
  )
    await form.getByRole("button", { name: "Remove the background picture" }).click();
  if (a.welcome) {
    await form.getByLabel("Welcome heading", { exact: true }).fill(a.welcome.heading);
    await form.getByLabel("Welcome text", { exact: true }).fill(a.welcome.body);
  }
  await page.locator("[data-save-bar]").getByRole("button", { name: "Review and save" }).click();
  await page
    .locator("[data-changes]")
    .getByRole("button", { name: /^Save \d+ changes?$/ })
    .click();
  await expect(page.locator("[data-save-result]")).toContainText("Site and branding saved.");
  return page.getByRole("region", { name: "Colour", exact: true });
}

/** Gives the sample academy its brand on Site and branding: a made-up logo, drawn here, and its green. */
export async function brandNorthfield(browser: Browser, page: Page) {
  return brandAcademy(page, {
    name: "Northfield Academy",
    // SCREENS_BLUE=1: the same pictures in Kanati's own blue, with no academy colour.
    colour: process.env.SCREENS_BLUE === "1" ? "" : "Green",
    logo: await northfieldLogo(browser),
  });
}

const LINK = /https?:\/\/\S+\/api\/auth\/magic-link\/verify\S+/;

/**
 * The sign-in links emailed to someone, oldest first. Only sign-in emails count: another email (a security notice,
 * say) can reach the same address between asking for a link and reading it.
 */
function signInLinks(address: string): string[] {
  return readFileSync(screensOutbox, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; text: string })
    .filter((e) => e.to === address)
    .flatMap((e) => e.text.match(LINK)?.[0] ?? []);
}

/** A browser context signed in as someone, by the emailed link, like a real person. */
export async function signedIn(browser: Browser, address: string, options = {}) {
  // The sign-in limits are for real people; the screenshots sign in many times in a few minutes.
  await sql("delete from request_limits; delete from rate_limit");
  // No second sign-in check for learners (decision 34). Staff always pass it (ASVS 4.0.3 V4.3.1): it is done for
  // them below, so the pictures show the pages, not the check.
  await sql(
    `insert into settings (key, value) values ('sessions', '{"checkTypes":[]}')
     on conflict (key) do update set value = settings.value || '{"checkTypes":[]}'`,
  );
  const context = await browser.newContext(options);
  // For the marketing set only: menu items not built yet are left out (the product itself still shows
  // them to staff), and so is the version number at the foot of the page.
  await context.addInitScript(() => {
    const css = `span[title$=": later, no page yet"], li:has(> span[title="No page yet: on the roadmap for later"]), .k-ver { display: none !important; }`;
    const add = () => {
      const s = document.createElement("style");
      s.textContent = css;
      document.head.appendChild(s);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add);
  });
  const page = await context.newPage();
  const before = signInLinks(address).length;
  await page.goto("/");
  await page.getByLabel("Email address").fill(address);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect.poll(() => signInLinks(address).length).toBeGreaterThan(before);
  await page.goto(signInLinks(address).at(-1) as string);
  await page.waitForURL((u) => !u.pathname.startsWith("/api/"));
  await passCheck(page, address, SCREENS_SECRET, sql);
  return { context, page };
}

/** Saves the page as name-light.png and name-dark.png. */
export async function shoot(
  page: Page,
  name: string,
  opts: { dark?: boolean; fullPage?: boolean; reload?: boolean } = {},
) {
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(300);
  // SCREENS_BLUE=1 saves the blue pictures beside the others: 10-admin-dashboard-blue-light.png.
  if (process.env.SCREENS_BLUE === "1") name = `${name}-blue`;
  await page.screenshot({ path: `${OUT}/${name}-light.png`, fullPage: opts.fullPage ?? false });
  if (opts.dark !== false) {
    await page.emulateMedia({ colorScheme: "dark" });
    // Pages outside the signed-in frame (sign-in) choose light or dark as they load: load it again.
    if (opts.reload) await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${name}-dark.png`, fullPage: opts.fullPage ?? false });
    await page.emulateMedia({ colorScheme: "light" });
  }
}
