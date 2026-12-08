import { readFileSync } from "node:fs";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { sql } from "./db";
import { requestLink, signInByEmail, signInEmailsTo } from "./helpers";
import { expect, test as readyTest } from "./ready";
import { resetRequestLimits, resetSettings } from "./reset";

/**
 * What the smoke tests share (test plan section SM, decision 0098). A smoke test is one person's journey: the
 * clicks they make on the real product and the one result they came for. Three rules keep a red result meaning
 * that the product is at fault:
 *
 * - Each file makes its own people and courses, named for its journey, and removes its earlier copies first. No
 *   file needs another to have run, and a file can be run again on the same database.
 * - Each file starts from the same site-wide settings and notices, and puts them back when it ends.
 * - A failure says which of three things went wrong: the starting data could not be made (the test is at fault),
 *   a click could not be made, or the result was not reached.
 * - No click lands before the page is ready for it (`holdClicks`).
 */

/**
 * A page drawn by the server can be seen before its scripts have taken it over, and a click made in that moment is
 * lost. A person rarely manages it; a test does it every time the machine is busy. Until the page carries its
 * ready mark (`data-hydrated`, set in app/root.tsx) it takes no clicks, so every click waits for it, however the
 * page was reached. Pages that are not the site's own (a file, a JSON reply) carry no `data-app` mark and are left
 * alone. The rule is added to the page's style sheets directly, which a content security policy allows.
 */
async function holdClicks(context: BrowserContext) {
  await context.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("html[data-app]:not([data-hydrated]) body { pointer-events: none !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  return context;
}

/** Playwright's `test` as the smoke tests use it: the page it hands over holds its clicks until it is ready. */
export const test = readyTest.extend({
  context: async ({ context }, use) => {
    await use(await holdClicks(context));
  },
});

/** Every smoke test's people have an address here, so a file removes only its own. */
export const address = (journey: number, who: string) => `sm${journey}.${who}@smoke.example.test`;

async function knownSite() {
  await sql("delete from policy_acceptances");
  await sql("delete from policy_versions");
  // The starting settings, and a privacy notice nobody is asked to confirm (tests-e2e/reset.ts).
  await resetSettings();
}

/** Called once at the top of every smoke test file. */
export function startSmoke(t: typeof test) {
  t.beforeAll(knownSite);
  t.afterAll(knownSite);
  t.beforeEach(resetRequestLimits);
}

const labelled = (label: string, cause: unknown) => {
  const error = new Error(`${label}\n${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  if (cause instanceof Error && cause.stack) error.stack = `${error.message}\n${cause.stack}`;
  return error;
};

/** Makes what the journey starts with. A failure here is a fault in the test, never in the product. */
export async function startsWith<T>(words: string, make: () => Promise<T>): Promise<T> {
  return test.step(`Starts with: ${words}`, async () => {
    try {
      return await make();
    } catch (e) {
      throw labelled(`TEST AT FAULT: the starting data could not be made (${words}).`, e);
    }
  });
}

/** One of the person's clicks, in the words of the test's definition. */
export async function click(words: string, act: () => Promise<unknown>) {
  await test.step(`Click: ${words}`, async () => {
    try {
      await act();
    } catch (e) {
      throw labelled(`A CLICK COULD NOT BE MADE: ${words}`, e);
    }
  });
}

/** The one result the person came for. */
export async function result(words: string, check: () => Promise<unknown>) {
  await test.step(`It worked if: ${words}`, async () => {
    try {
      await check();
    } catch (e) {
      throw labelled(`THE RESULT WAS NOT REACHED: ${words}`, e);
    }
  });
}

/** A person, made afresh: any earlier copy goes first, with everything they did. */
export async function person(email: string, name: string, role = "learner"): Promise<string> {
  await sql(`delete from "user" where email = $1`, [email]);
  const [row] = await sql<{ id: string }>(
    `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
     values (gen_random_uuid(), $1, $2, true, $3, now(), now()) returning id`,
    [name, email, role],
  );
  return row?.id as string;
}

/**
 * The product's own rules for a course. Loaded by name: the course model is type-checked with the app, not with
 * the browser tests.
 */
const COURSE_MODEL = "../app/config/course-model";
const courseModel = (): Promise<{ courseSchema: { parse: (doc: unknown) => unknown } }> =>
  import(/* @vite-ignore */ COURSE_MODEL);

type Item = Record<string, unknown> & { id: string; kind: string; title: string };
type Module = { id: string; title: string; opens?: string; items: Item[] };

/** A page of a course with one paragraph. `doneWhen` is "end" (reaching its end) or "marked" (Mark as done). */
export const coursePage = (id: string, title: string, doneWhen: "end" | "marked" = "end"): Item => ({
  id,
  kind: "page",
  title,
  required: true,
  doneWhen,
  blocks: [{ id: `${id}-text`, type: "text", text: `${title}: what to know.` }],
});

/** A whole course as the product keeps it. */
export function courseDoc(
  title: string,
  modules: Module[],
  o: { selfEnrol?: boolean; certificate?: boolean; order?: "any" | "module"; newVersion?: string } = {},
) {
  return {
    details: {
      title,
      shortDescription: `About ${title}.`,
      description: "",
      outcomes: ["Know what to do"],
      category: "",
      tags: [],
      code: "",
      durationMinutes: 10,
      level: "",
      cpdHours: null,
      imageKey: "",
      imageAlt: "",
    },
    access: { visibility: "everyone", groupIds: [], selfEnrol: o.selfEnrol ?? false, canLeave: false },
    rules: {
      order: o.order ?? "any",
      completion: "required",
      dueKind: "none",
      dueDays: null,
      dueDate: "",
      accessDays: null,
      certificate: o.certificate ? "standard" : "none",
      newVersion: o.newVersion ?? "stay",
    },
    modules: modules.map((m) => ({
      id: m.id,
      title: m.title,
      intro: "",
      opens: m.opens ?? "straight",
      opensOn: "",
      items: m.items,
    })),
  };
}

/**
 * A course, made afresh by its title: published as version 1, or left as a draft, or as a draft that has been
 * approved and waits to be published. The course is read by the product's own rules first, so one the product
 * would refuse stops here, as a fault in the test.
 */
export async function course(
  title: string,
  doc: object,
  as: "published" | "draft" | "approved" = "published",
): Promise<string> {
  await sql(`delete from courses where title = $1`, [title]);
  const content = JSON.stringify((await courseModel()).courseSchema.parse(doc));
  // A published course goes back to being a draft, for the next version, as the product leaves it.
  const [row] = await sql<{ id: string }>(
    `insert into courses (title, state, draft, published_version) values ($1, $2, $3, $4) returning id`,
    [title, as === "approved" ? "approved" : "draft", content, as === "published" ? 1 : null],
  );
  if (as === "published")
    await sql(`insert into course_versions (course_id, version, content) values ($1, 1, $2)`, [
      row?.id,
      content,
    ]);
  return row?.id as string;
}

/** Puts a person on a published course, as an administrator's enrolment does. */
export async function enrol(courseId: string, userId: string, done: string[] = []): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `insert into enrolments (course_id, user_id, course_version, source, status, started_at)
     values ($1, $2, 1, 'admin', 'active', $3) returning id`,
    [courseId, userId, done.length ? new Date() : null],
  );
  for (const item of done)
    await sql(`insert into item_progress (enrolment_id, item_id, done_at) values ($1, $2, now())`, [
      row?.id,
      item,
    ]);
  return row?.id as string;
}

/**
 * Does something that saves a file, as a person selecting a download does, and gives the file's first bytes, which
 * say what kind of file arrived ("%PDF-" for a PDF).
 */
export async function downloaded(page: Page, act: () => Promise<unknown>): Promise<string> {
  const [file] = await Promise.all([page.waitForEvent("download"), act()]);
  const path = await file.path();
  return readFileSync(path).subarray(0, 5).toString("latin1");
}

/**
 * Opens a page of administration from the side menu, as a member of staff does: the heading it sits under is opened
 * first if it is folded. The page is found by its own name, without the count some menu lines carry beside it.
 */
export async function fromAdminMenu(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Administration" });
  const named = page.locator("[data-label]", { hasText: new RegExp(`^${name}$`) });
  const link = nav.locator("a").filter({ has: named }).first();
  await expect(async () => {
    if (!(await link.isVisible()))
      await nav
        .locator("details")
        .filter({ has: page.locator("a").filter({ has: named }) })
        .locator("summary")
        .first()
        .click({ timeout: 2_000 });
    await expect(link).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await link.click();
}

/** Finds people on the People list by name, as an administrator types it into the list's search. */
export async function findPerson(page: Page, name: string) {
  const search = page.getByRole("search", { name: "Find people" }).getByRole("searchbox");
  await search.fill(name);
  await search.press("Enter");
  await expect(page).toHaveURL(/[?&]q=/);
}

/**
 * Asks for a sign-in link as the person does, and is sure none was sent to them. The sign-in page gives the same
 * answer whoever asks, so the proof is in the emails: a link asked for afterwards by someone who can sign in
 * (`other`) has arrived, and theirs has not.
 */
export async function asksForLinkAndGetsNone(browser: Browser, page: Page, email: string, other: string) {
  const before = signInEmailsTo(email).length;
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const second = await ownBrowser(browser);
  await requestLink(second, other);
  await second.context().close();
  expect(signInEmailsTo(email).length, `sign-in links sent to ${email} after asking`).toBe(before);
}

/**
 * What the page shows: the words a person can see on it, and nothing held out of sight in its source. A journey's
 * result is about what the person is shown.
 */
export const shown = (page: Page): Promise<string> =>
  // biome-ignore lint/performance/useDomNodeTextContent: the words as drawn are wanted here, not the source's text.
  page.locator("body").innerText();

/** A browser of the person's own, with nobody signed in. */
export async function ownBrowser(browser: Browser): Promise<Page> {
  return (await holdClicks(await browser.newContext())).newPage();
}

/** A browser of the person's own, signed in by their emailed link (and the second check, for staff). */
export async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await ownBrowser(browser);
  await signInByEmail(page, email);
  return page;
}

export { expect, sql };
