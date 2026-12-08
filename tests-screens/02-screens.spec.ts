import { expect, type Page, test } from "@playwright/test";
import { scormZip } from "../tests/fixtures/scorm-packages";
import { addItem, newCourse, openItem } from "../tests-e2e/builder";
import { prepareEnrolment, prepareSettings, switchClaudeOn } from "./claude";
import { sql } from "./db";
import { brandNorthfield, shoot, signedIn } from "./helpers";
import { ADMIN, LEARNER, REVIEWER } from "./seed";

// The Northfield sample's pictures: not taken on the demo data (SCREENS_DATA=demo, 03-website.spec.ts).
test.skip(process.env.SCREENS_DATA === "demo", "These pictures use the Northfield sample.");

test.describe.configure({ mode: "serial" });

/** The outline of the course player, as a learner sees it. */
const outline = (page: Page) => page.getByRole("navigation", { name: "Course outline" }).first();
const courseId = async (title: string) =>
  (await sql<{ id: string }>(`select id from courses where title = $1`, [title]))[0]?.id as string;
const personId = async (email: string) =>
  (await sql<{ id: string }>(`select id from "user" where email = $1`, [email]))[0]?.id as string;

// The old course editor's picture (01-course-editor) is replaced by the course builder's (21 and 22, in
// 03-website.spec.ts).
test("03 exam settings", async ({ browser }) => {
  const { context, page } = await signedIn(browser, ADMIN.email);
  await page.goto(`/admin/courses/${await courseId("Fire Safety Essentials")}`);
  await openItem(page, "Final exam", "Test");
  await expect(page.getByLabel("Pass mark (%)")).toBeVisible();
  await shoot(page, "03-exam-settings");
  await context.close();
});

test("02 adding a SCORM package", async ({ browser }) => {
  const { context, page } = await signedIn(browser, ADMIN.email);
  await newCourse(page, "Ladder Safety (interactive)");
  await addItem(page, "Module 1", "Course package");
  await openItem(page, "New course package");
  await page.getByLabel("Course package (.zip)").setInputFiles({
    name: "ladder-safety.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(scormZip("scorm12")),
  });
  await expect(page.getByText(/SCORM 1.2 package, uploaded from ladder-safety.zip/)).toBeVisible({
    timeout: 20_000,
  });
  await shoot(page, "02-scorm-package");
  await context.close();
});

test("04 a learner taking an exam on a phone", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "jack.hughes@northfield.example", {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await page.goto(`/learn/${await courseId("Fire Safety Essentials")}`);
  await page
    .getByRole("button", { name: /Final exam/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Start/ })
    .first()
    .click();
  await page.getByRole("radio", { name: "True" }).first().check();
  // The exam itself, just under the top row.
  await page.evaluate(() => {
    const h = [...document.querySelectorAll("h1")].find((e) => e.textContent?.includes("Final exam"));
    if (h) window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 80);
  });
  await shoot(page, "04-exam-on-phone");
  await context.close();
});

test("05 exam results by topic, 06 expert review", async ({ browser }) => {
  const { context, page } = await signedIn(browser, ADMIN.email);
  const amira = await personId(LEARNER.email);
  const [a] = await sql<{ id: string }>(`select id from exam_attempts where user_id = $1`, [amira]);
  await page.goto(`/admin/people/${amira}?tab=performance`);
  await page.waitForLoadState("networkidle");
  await shoot(page, "05-exam-results");
  await page.goto(`/admin/people/${amira}/attempts/${a?.id}`);
  await shoot(page, "05-exam-attempt");
  await context.close();

  const reviewer = await signedIn(browser, REVIEWER.email);
  await reviewer.page.goto(`/admin/courses/${await courseId("Leading Safe Teams")}/review`);
  await reviewer.page.waitForLoadState("networkidle");
  await shoot(reviewer.page, "06-expert-review");
  await reviewer.context.close();
});

test("09 spreadsheet import, checked rows", async ({ browser }) => {
  const { context, page } = await signedIn(browser, ADMIN.email);
  const csv = [
    "Full name,Email,Group",
    "Hannah Price,hannah.price@northfield.example,North West team",
    "Imran Siddiqui,imran.siddiqui@northfield.example,Yorkshire team",
    "Lucy Bennett,lucy.bennett@northfield.example,Partner colleges",
    "Mark Dawson,mark.dawson@northfield,Yorkshire team",
    "Amira Hassan,amira.hassan@northfield.example,North West team",
  ].join("\n");
  await page.goto("/admin/people/import");
  await page.getByLabel("People allocated into groups").check();
  await page.getByLabel("Choose an Excel or CSV file").setInputFiles({
    name: "new-starters.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await page.getByRole("button", { name: "Check rows" }).click();
  const check = page.getByRole("region", { name: "Check before applying" });
  await expect(check).toBeVisible();
  await check.scrollIntoViewIfNeeded();
  await shoot(page, "09-import-checked-rows");
  await context.close();
});

test("14 the course player, partway through a course", async ({ browser }) => {
  // Ben has finished the first module of Manual Handling at Work and is on to the second.
  const { context, page } = await signedIn(browser, "ben.carter@northfield.example");
  await page.goto(`/learn/${await courseId("Manual Handling at Work")}`);
  await outline(page)
    .getByRole("button", { name: /Three short scenarios/ })
    .click();
  await page.waitForLoadState("networkidle");
  await shoot(page, "14-course-player");
  await context.close();
});

test("15 Check before saving, 20 a change prepared by Claude from start to finish", async ({ browser }) => {
  const admin = await personId(ADMIN.email);
  await switchClaudeOn(admin);
  const { context, page } = await signedIn(browser, ADMIN.email);

  // What Claude prepares when asked "enrol the Yorkshire team on First Aid Awareness, due end of March".
  const enrol = await prepareEnrolment(admin, {
    courseId: await courseId("First Aid Awareness"),
    groupName: "Yorkshire team",
    emails: [LEARNER.email],
    dueDate: "2027-03-31",
  });
  await page.goto(enrol.path);
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
  await shoot(page, "15-claude-check-before-saving");
  await shoot(page, "20-claude-flow-1-prepared-enrolment", { dark: false });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Saved: Enrol");
  await shoot(page, "20-claude-flow-2-saved", { dark: false });
  // No third still for the enrolment: saved enrolments go to the audit log, and Change history lists only
  // settings and course changes, so it has no "prepared by Claude" entry to show.

  // The same steps for a settings change ("send overdue reminders every 3 days, up to 5 times"), which Change
  // history lists as prepared by Claude, with Undo.
  const settings = await prepareSettings(admin, "notifications", { overdue: { every: 3, times: 5 } });
  await page.goto(settings.path);
  await shoot(page, "21-claude-settings-flow-1-check-before-saving", { dark: false });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Saved:");
  await shoot(page, "21-claude-settings-flow-2-saved", { dark: false });
  await page.goto("/admin/history");
  await expect(page.getByText(/prepared by Claude/).first()).toBeVisible();
  await shoot(page, "21-claude-settings-flow-3-change-history", { dark: false });
  await context.close();
});

test("12 branding settings", async ({ browser }) => {
  const { context, page } = await signedIn(browser, ADMIN.email);
  const region = await brandNorthfield(browser, page);
  await region.scrollIntoViewIfNeeded();
  await shoot(page, "12-branding-settings");
  await context.close();
  // The learner's Home in this brand (12-learner-home-branded) is one of the website's pictures, on the demo
  // data: 03-website.spec.ts.
});
