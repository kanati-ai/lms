import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { outboxFile } from "../playwright.config";
import { passCheck } from "./check";
import { expect, type Locator, type Page } from "./ready";

export type Email = { to: string; subject: string; text: string; html: string; sentAt: string };

export function outbox(): Email[] {
  return readFileSync(outboxFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Email);
}

export function emailsTo(address: string): Email[] {
  return outbox().filter((e) => e.to === address);
}

export function linkIn(email: Email): string {
  const match = email.text.match(/https?:\/\/\S+\/api\/auth\/magic-link\/verify\S+/);
  if (!match) throw new Error(`No sign-in link in email "${email.subject}"`);
  return match[0];
}

/** Sign-in emails only: other emails (a help request, say) can reach the same address at any time. */
export const signInEmailsTo = (address: string) =>
  emailsTo(address).filter((e) => /\/api\/auth\/magic-link\/verify/.test(e.text));

/** Requests a sign-in link through the page and returns it from the outbox. */
export async function requestLink(page: Page, address: string): Promise<string> {
  const before = signInEmailsTo(address).length;
  await page.goto("/");
  await page.getByLabel("Email address").fill(address);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect.poll(() => signInEmailsTo(address).length).toBe(before + 1);
  const emails = signInEmailsTo(address);
  return linkIn(emails[emails.length - 1]!);
}

export async function signInByEmail(page: Page, address: string) {
  const link = await requestLink(page, address);
  await page.goto(link);
  // Staff then pass multi-factor authentication, which administration rights always need (ASVS 4.0.3 V4.3.1).
  await passCheck(page, address);
  // Home, or the Dashboard for someone who looks after settings while the site's set-up jobs are not all done
  // (rule A19).
  await expect(page).toHaveURL(/\/(home|admin)$/);
}

/**
 * Waits for anything that is moving to finish (the menu opening, a panel springing out, the page settling
 * after the window changes size), so a check looks at the page as it comes to rest, not part-way through.
 */
export async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.race([
      // Two frames first: a change of theme or window size starts its movement on the next frame.
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime as number))
            .map((a) => a.finished.catch(() => undefined)),
        ),
      ),
      new Promise((r) => setTimeout(r, 2000)),
    ]),
  );
}

/**
 * Does something that moves to another page of the course, and waits until that page is showing: its address and
 * its main heading have both changed. The address changes before the new page is drawn, so the heading is what
 * shows it has arrived; acting sooner can act on the page being left.
 */
export async function toAnotherPage(page: Page, go: () => Promise<unknown>) {
  const url = page.url();
  const heading = page.getByRole("heading", { level: 1 }).first();
  await expect(heading).toBeVisible();
  const before = (await heading.textContent()) ?? "";
  await go();
  await expect(page).not.toHaveURL(url);
  await expect(heading).not.toHaveText(before);
}

/**
 * Waits for the page to be fully at rest before measuring it: its fonts loaded and nothing moving. Playwright
 * advises against waiting for the network to go quiet, so measurements wait for these instead.
 */
export async function atRest(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await settled(page);
}

/** The button in the top bar that shows or hides the side menu. */
export const menuButton = (page: Page) => page.getByRole("button", { name: "Show or hide the menu" });

/**
 * Back to the page's parent (decision 61): in the top bar on a tablet or computer, above the page on a phone. Its name
 * is "Back to" the parent's name.
 */
export const backLink = (page: Page) =>
  page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: /^Back to / });

/** Opens or closes the side menu. A click before the page's scripts have loaded does nothing, so it is tried again. */
export async function setMenu(page: Page, state: "open" | "closed") {
  const want = state === "open" ? "true" : "false";
  await expect(async () => {
    if ((await menuButton(page).getAttribute("aria-expanded")) !== want)
      await menuButton(page).click({ timeout: 1000 });
    await expect(menuButton(page)).toHaveAttribute("aria-expanded", want, { timeout: 1000 });
    await expect(page.locator("html")).toHaveAttribute("data-k-menu", state, { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await settled(page);
}

/** Opens the other filters above the People list (they sit behind "Filters"). */
export async function openFilters(page: Page) {
  const filters = page.getByRole("button", { name: /^Filters/ });
  await expect(async () => {
    if (!(await page.getByRole("button", { name: "Show", exact: true }).isVisible()))
      await filters.click({ timeout: 1000 });
    await expect(page.getByRole("button", { name: "Show", exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * The page checked against WCAG 2.2 AA. `within` checks only one part, such as a drop-down while it is open: the
 * page behind it is checked on its own, and a drop-down covering part of it is not a fault in the page.
 */
export async function expectNoAccessibilityViolations(page: Page, label: string, within?: string) {
  await settled(page);
  const axe = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]);
  const results = await (within ? axe.include(within) : axe).analyze();
  // A control scrolled part-way under a bar fixed to the window's edge is reported as too small where it happens to
  // be, though a person scrolls it clear before using it. Each such control is brought to the middle of the view and
  // judged again there, on its own; it stays a fault unless it passes in view. Where the page was scrolled to is put
  // back afterwards.
  for (const v of results.violations.filter((x) => x.id === "target-size")) {
    const kept: typeof v.nodes = [];
    for (const n of v.nodes) {
      const sel = n.target.length === 1 && typeof n.target[0] === "string" ? n.target[0] : null;
      if (!sel || !/partially obscured/.test(n.failureSummary ?? "")) {
        kept.push(n);
        continue;
      }
      const back = await page.evaluate((s) => {
        const el = document.querySelector(s);
        if (!el) return null;
        const was: [number[], number][] = [];
        const path = (e: Element) => {
          const p: number[] = [];
          for (let x: Element | null = e; x?.parentElement; x = x.parentElement)
            p.unshift([...x.parentElement.children].indexOf(x));
          return p;
        };
        for (let a: Element | null = el.parentElement; a; a = a.parentElement)
          if (a.scrollHeight > a.clientHeight) was.push([path(a), a.scrollTop]);
        el.scrollIntoView({ block: "center", behavior: "instant" });
        return was;
      }, sel);
      if (back === null) {
        kept.push(n);
        continue;
      }
      await settled(page);
      const again = await new AxeBuilder({ page }).withRules(["target-size"]).include(sel).analyze();
      if (again.violations.length > 0) kept.push(n);
      await page.evaluate((was) => {
        for (const [p, top] of was) {
          let e: Element | null = document.documentElement;
          for (const i of p) e = e?.children[i] ?? null;
          if (e) e.scrollTop = top;
        }
      }, back);
      await settled(page);
    }
    v.nodes = kept;
  }
  results.violations = results.violations.filter((v) => v.nodes.length > 0);
  const summary = results.violations.map(
    (v) =>
      `${v.id}: ${v.help} (${v.nodes.length})\n` +
      v.nodes
        .slice(0, 3)
        .map((n) => `  ${n.target.join(" ")}: ${(n.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 200)}`)
        .join("\n"),
  );
  expect(summary, `Accessibility violations on ${label}`).toEqual([]);
}

/**
 * How far the page runs past its space sideways, in pixels: past the window, or past the frame's main pane, which
 * scrolls inside itself on tablets and computers (docs/features/next-gen-look.md), or a course's own pane, or the
 * course builder's middle pane. More than 0 means something is
 * cut off or needs sideways scrolling. On a phone, and on pages with no frame, only the window is measured.
 */
export const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => {
    const pane = document.querySelector(".k-main, .cv-main, .b-pane, .b-board");
    return Math.max(
      document.documentElement.scrollWidth - window.innerWidth,
      pane ? pane.scrollWidth - pane.clientWidth : 0,
    );
  });

/** Scrolls the page: the frame's main pane where it scrolls inside itself, the window otherwise (a phone). */
export const scrollPageTo = (page: Page, top: number) =>
  page.evaluate((y) => {
    const pane = document.querySelector<HTMLElement>(".k-main, .cv-main");
    if (pane && getComputedStyle(pane).overflowY !== "visible" && pane.scrollHeight > pane.clientHeight)
      pane.scrollTop = y;
    else window.scrollTo(0, y);
  }, top);

/** The account button at the foot of the side menu (computers and tablets). */
export const accountButton = (page: Page) => page.locator("#menu summary.k-acct");

/**
 * Opens the account menu from the foot of the side menu and returns it. A click before the page's scripts have
 * loaded opens it all the same (it is a disclosure), so this only waits for it to be showing.
 */
export async function openAccountMenu(page: Page) {
  const panel = page.locator("#menu .k-pop");
  await expect(async () => {
    if (!(await panel.isVisible())) await accountButton(page).click({ timeout: 1000 });
    await expect(panel).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await settled(page);
  return panel;
}

export async function expectFitsPhoneWidth(page: Page, label: string) {
  await page.setViewportSize({ width: 375, height: 800 });
  await settled(page);
  const overflow = await sidewaysOverflow(page);
  expect(overflow, `Sideways scrolling on ${label} at 375px`).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  // Back at full width the side menu slides back in and moves the page, so the next click waits for it to stop.
  await settled(page);
}

/** A browser signed in by email as a staff member, on the administration area. */
export async function signedInStaff(browser: import("@playwright/test").Browser, address: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInByEmail(page, address);
  await page.goto("/admin");
  return { context, page };
}

/** The administration menu as headings and pages, whether each heading is open or not. Later items end in "(later)". */
export async function adminMenuShape(page: Page): Promise<(string | [string, string[]])[]> {
  return page.getByRole("navigation", { name: "Administration" }).evaluate((nav) =>
    [...nav.querySelectorAll(":scope > ul > li")].map((li) => {
      // Each row's name is marked, so a count beside it is not read as part of the name.
      const label = (el: Element | null) => (el?.querySelector("[data-label]")?.textContent ?? "").trim();
      const details = li.querySelector("details");
      if (!details) return label(li);
      const heading = label(details.querySelector("summary"));
      // A heading's small headings hold lists of their own: only the pages are listed. Pages not built yet are not in
      // the menu (decision 61).
      const pages = [...details.querySelectorAll("ul > li")]
        .filter((p) => !p.querySelector("ul"))
        .map((p) => label(p));
      return [heading, pages] as [string, string[]];
    }),
  );
}

/** A course's icon on Learning (docs/features/learner-design.md, section 5), found by the name under it. */
export function learningIcon(page: Page, name: string | RegExp) {
  return page
    .getByRole("region", { name: "Courses to do" })
    .locator("button[data-course]")
    .filter({ hasText: name });
}

/**
 * Opens a course's details from its icon on Learning: a drawer on phones and tablets, a panel beside the icon on a
 * wide screen with a mouse. Tried again if the first click came before the page was ready.
 */
export async function openCourseDetails(page: Page, name: string | RegExp) {
  const details = page.getByRole("dialog", { name });
  await expect(async () => {
    if (!(await details.isVisible())) await learningIcon(page, name).click();
    await expect(details).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  return details;
}

/** Opens a course from Learning as a learner does: its icon, then Start or Continue. */
export async function openCourseFromLearning(page: Page, name: string | RegExp) {
  const details = await openCourseDetails(page, name);
  await details.getByRole("link", { name: /^(Start|Continue)$/ }).click();
  await expect(page).toHaveURL(/\/learn\/[0-9a-f-]{36}$/);
}

/**
 * The course view's Contents (docs/features/course-view.md, section 4): a panel beside the page on a computer, a
 * dialog over it on a tablet or a phone. Opened if it is folded.
 */
export async function contents(page: Page) {
  const panel = page.locator("#contents");
  await expect(async () => {
    if (!(await panel.isVisible()))
      await page.locator('button[aria-controls="contents"]:visible').first().click({ timeout: 2000 });
    await expect(panel).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return panel;
}

/** Opens a page of the course from Contents, by (part of) its title. */
export async function openCoursePage(page: Page, title: string | RegExp) {
  const panel = await contents(page);
  const name = typeof title === "string" ? new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : title;
  const link = panel.getByRole("link", { name }).first();
  const id = await link.getAttribute("data-contents-page");
  await link.click();
  // The page is open once the address carries it (Contents stays open beside the page on a computer). A page that
  // finishes the course as it opens leads straight on to the finished screen.
  await expect(page).toHaveURL(new RegExp(`[?&]at=(${id}|done)(&|$)`));
}

/**
 * Waits until the page has been open as long as a person takes to fill in a form that must come at a person's speed
 * (app/server/form-timing.ts): the page's own stamp says when it was drawn.
 */
export async function atPersonSpeed(page: Page, leastMs: number) {
  const stamp = await page.locator('input[name="_drawn"]').first().inputValue();
  const drawn = Number(stamp.split(".")[0]);
  expect(drawn).toBeGreaterThan(0);
  await expect.poll(() => Date.now() - drawn, { intervals: [100] }).toBeGreaterThan(leastMs + 100);
}

/**
 * Presses a lesson's Next and goes on to the next page. For a learner a Lesson done screen comes between two lessons
 * (decision 0086): its own Next is pressed too, so a test written to go from one page to the next still does.
 */
export async function nextLesson(page: Page, next: Locator) {
  const before = page.url();
  await next.click();
  await expect.poll(() => page.url()).not.toBe(before);
  if (/[?&]at=ld-/.test(page.url())) {
    await expect(page.locator("[data-lesson-done]")).toBeVisible();
    await page.locator("[data-lesson-next]").click();
    await expect(page.locator("[data-lesson-done]")).toHaveCount(0);
  }
}
