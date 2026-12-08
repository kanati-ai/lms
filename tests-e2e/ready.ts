import { type Browser, type BrowserContext, test as base, type Page } from "@playwright/test";
import { sql } from "./db";

/**
 * Every browser test imports `test` from here rather than from Playwright directly. It is Playwright's own `test`
 * with one addition: after any full page load (goto, reload, back, forward), it waits until the site's scripts
 * have taken over the page (the `data-hydrated` mark set in app/root.tsx). Until then a click can be lost, which on
 * slower machines made different tests fail on different runs. Pages that are not the site's own (a file, a
 * JSON reply) carry no `data-app` mark and are not waited for.
 */
export * from "@playwright/test";

const READY_TIMEOUT = 20_000;
const patched = new WeakSet<object>();

async function untilReady(page: Page) {
  await page
    .waitForFunction(
      () => {
        const html = document.documentElement;
        return !html.hasAttribute("data-app") || html.hasAttribute("data-hydrated");
      },
      null,
      { timeout: READY_TIMEOUT },
    )
    .catch((error: unknown) => {
      // Fail loudly: a page that never becomes ready is a fault in the site or in this wait, and swallowing the
      // time-out once hid that every error page cost 20 seconds.
      if (page.isClosed()) return;
      throw new Error(
        `The page at ${page.url()} never became ready (no data-hydrated mark after ${READY_TIMEOUT / 1000} s)`,
        { cause: error },
      );
    });
}

/**
 * E2E_SLOWDOWN=4 runs each page's scripts four times slower (Chromium only), to reproduce here the timing of
 * GitHub's slower machines.
 */
const slowdown = Number(process.env.E2E_SLOWDOWN ?? 0);

function readyPage(page: Page) {
  if (patched.has(page)) return page;
  patched.add(page);
  if (slowdown > 1 && page.context().browser()?.browserType().name() === "chromium")
    void page
      .context()
      .newCDPSession(page)
      .then((cdp) => cdp.send("Emulation.setCPUThrottlingRate", { rate: slowdown }))
      .catch(() => undefined);
  for (const name of ["goto", "reload", "goBack", "goForward"] as const) {
    const original = page[name].bind(page) as (...args: unknown[]) => Promise<unknown>;
    (page as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
      const result = await original(...args);
      await untilReady(page);
      return result;
    };
  }
  return page;
}

function readyContext(context: BrowserContext) {
  if (patched.has(context)) return context;
  patched.add(context);
  // An item's pop-up is laid out as it was before the live preview (decision 0092) unless a test asks for the
  // preview: the earlier tests were written for that layout, which the Live preview button still gives.
  void context.addInitScript(() => {
    try {
      if (window.localStorage.getItem("kanati-pop-live") === null)
        window.localStorage.setItem("kanati-pop-live", "off");
    } catch {
      // No storage on this page (a file, an error page).
    }
  });
  for (const page of context.pages()) readyPage(page);
  context.on("page", readyPage);
  return context;
}

function readyBrowser(browser: Browser) {
  if (patched.has(browser)) return browser;
  patched.add(browser);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => readyContext(await newContext(...args));
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => readyPage(await newPage(...args));
  return browser;
}

/**
 * Every browser test comes from the one address (this computer), which the site now counts like any visitor's
 * (security review M7). The counts per network for sign-in links and demo visits start again for each test, so one
 * file's sign-ins do not use up the next one's; the counts per email address, which test B8 checks, are kept.
 */
async function freshNetworkCounts() {
  if (!process.env.TEST_DATABASE_URL) return;
  await sql("delete from request_limits where key like 'sign-in:ip:%' or key like 'demo:enter:%'");
}

export const test = base.extend<{ networkCounts: undefined }, object>({
  networkCounts: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from this pattern; it needs none.
    async ({}, use) => {
      await freshNetworkCounts();
      await use(undefined);
    },
    { auto: true },
  ],
  browser: [
    async ({ browser }, use) => {
      await use(readyBrowser(browser));
    },
    { scope: "worker" },
  ],
  context: async ({ context }, use) => {
    await use(readyContext(context));
  },
  page: async ({ page }, use) => {
    await use(readyPage(page));
  },
});
