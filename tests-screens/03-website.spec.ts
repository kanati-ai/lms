import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { certificates } from "../app/db/schema";
import { certificatePdf, checkUrlFor } from "../app/server/certificates.server";
import { createDiskStorage } from "../server/disk-storage";
import { goStage } from "../tests-e2e/builder";
import { type Browser, expect, type Page, test } from "../tests-e2e/ready";
import {
  changeSettings,
  claudeAtWork,
  connectClaudeApp,
  prepareEnrolment,
  switchClaudeOn,
  withDb,
} from "./claude";
import { sql } from "./db";
import {
  type Academy,
  brandAcademy,
  brandNorthfield,
  lastEmail,
  northfieldLogo,
  OUT,
  shoot,
  signedIn,
  svgToPng,
  WEB,
} from "./helpers";
import { ADMIN, LEARNER } from "./seed";
import { BUILD_COURSE, courseIcons } from "./website-data";

/**
 * Pictures for the company website, about 2,000 pixels wide, of the sample academy in its own brand, on the live
 * demo site's data (website-data.ts): the administrator's dashboard, a learner's Home, the course builder with
 * Claude and at review, the certificate a learner downloads, the sign-in email and the sign-in page; Site and
 * branding, the learner's Home in two academies' brands, the sign-in page with a picture, and the site on a phone. Run with
 * SCREENS_DATA=demo and this file named, so the other files' pictures are not taken on this data.
 */

test.skip(
  process.env.SCREENS_DATA !== "demo",
  "The website's pictures use the demo data: SCREENS_DATA=demo.",
);
test.describe.configure({ mode: "serial" });

const courseId = async (title: string) =>
  (await sql<{ id: string }>(`select id from courses where title = $1`, [title]))[0]?.id as string;
const personId = async (email: string) =>
  (await sql<{ id: string }>(`select id from "user" where email = $1`, [email]))[0]?.id as string;

/** The academy's brand, as test 12 sets it, when this file runs on its own. */
async function branded(browser: Browser) {
  const [row] = await sql<{ logo: string | null }>(
    `select value->>'logoKey' as logo from settings where key = 'branding'`,
  );
  if (row?.logo) return;
  const { context, page } = await signedIn(browser, ADMIN.email);
  await brandNorthfield(browser, page);
  await context.close();
}

/** A short made-up document for the course's Sources, as a PDF. */
async function sourcePdf(title: string, lines: string[]) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText(title, { x: 56, y: 770, size: 18, font: bold, color: rgb(0.12, 0.37, 0.29) });
  lines.forEach((line, i) => {
    page.drawText(line, { x: 56, y: 730 - i * 18, size: 11, font });
  });
  return Buffer.from(await pdf.save());
}

test("10 the administrator's dashboard", async ({ browser }) => {
  await branded(browser);
  // Framed to end under Courses and Latest.
  const { context, page } = await signedIn(browser, ADMIN.email, {
    ...WEB,
    viewport: { width: 1440, height: 872 },
  });
  await page.goto("/admin");
  await page.waitForLoadState("networkidle");
  await shoot(page, "10-admin-dashboard");
  await context.close();
});

test("12 a learner's Home in the academy's brand", async ({ browser }) => {
  await branded(browser);
  const { context, page } = await signedIn(browser, LEARNER.email, {
    ...WEB,
    viewport: { width: 1440, height: 840 },
  });
  await page.goto("/home");
  await page.waitForLoadState("networkidle");
  await shoot(page, "12-learner-home-branded");
  await context.close();
});

test("21 the course builder with Claude, part-way through", async ({ browser }) => {
  await branded(browser);
  const admin = await personId(ADMIN.email);
  const id = await courseId(BUILD_COURSE);
  await switchClaudeOn(admin);
  await connectClaudeApp(admin);
  const { context, page } = await signedIn(browser, ADMIN.email, WEB);

  // The academy's own documents go into the course's Sources, where Claude reads them.
  await page.goto(`/admin/courses/${id}/sources`);
  await page.getByLabel("Files").setInputFiles([
    {
      name: "Customer service policy.pdf",
      mimeType: "application/pdf",
      buffer: await sourcePdf("Northfield Academy: customer service policy", [
        "1. Answer. Reply to every customer the same working day, even if only to say when you will.",
        "2. Choose. Phone for anything urgent or upsetting, where a voice helps.",
        "Email when the customer needs a written record. Chat for quick questions only.",
        "Letters for formal decisions, sent only by someone trained to write them.",
        "3. Check. Before every reply: name, account, the question asked and any promise made.",
        "4. Report. Log every complaint, note what it was about, and tell your team leader.",
      ]),
    },
    {
      name: "Reply checklist.pdf",
      mimeType: "application/pdf",
      buffer: await sourcePdf("Before you send a reply", [
        "Name: spelt as the customer spells it. Account: the right one, checked twice.",
        "Question: the one they asked, answered first. Promise: only what you can keep.",
        "Tone: polite and plain. Next step: what happens now, and when.",
      ]),
    },
  ]);
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("list", { name: "Sources" }).locator("li")).toHaveCount(2);

  // The designer picked three jobs and handed them over; Claude collected them and has sent two drafts back,
  // written from those documents.
  await claudeAtWork(admin, id, [
    {
      job: { stage: "sources", action: "Check every page against the sources", where: "The whole course" },
    },
    {
      job: {
        stage: "content",
        action: "Write the whole page from the outline",
        where: "“Choosing the right channel”",
        itemId: "page-checks",
      },
      draft: {
        kind: "page",
        itemId: "page-checks",
        note: "Written from section 2 of the customer service policy: one short paragraph for each way to reply, in the order the policy gives them.",
        content: {
          blocks: [
            { type: "heading", text: "Match the channel to the question" },
            {
              type: "text",
              text: "Phone suits anything urgent or upsetting, where hearing a voice helps.",
            },
            {
              type: "text",
              text: "Email is for when the customer needs a written record. Chat is for quick questions only.",
            },
            {
              type: "text",
              text: "Letters are for formal decisions. Only someone trained to write them should send one.",
            },
            {
              type: "callout",
              text: "Not sure which to use? Ask your team leader before you reply, not after.",
            },
          ],
        },
      },
    },
    {
      job: {
        stage: "content",
        action: "Make it plainer",
        where: "“Why first replies matter”, paragraph 2",
        itemId: "page-why",
        blockId: "block-why-2",
      },
      draft: {
        kind: "block",
        itemId: "page-why",
        blockId: "block-why-2",
        place: "replace",
        note: "Same meaning in half the words, and it leads with the point the policy makes first.",
        content: {
          type: "text",
          text: "A careless first reply causes more complaints than almost anything else. Most start with a quick answer nobody checked.",
        },
      },
    },
  ]);
  // Handed over in the morning, with Claude's drafts arriving a few minutes later.
  await sql(
    `update course_claude_jobs set handed_over_at = date_trunc('day', now()) + interval '9 hours 40 minutes',
       collected_at = date_trunc('day', now()) + interval '9 hours 41 minutes' where course_id = $1`,
    [id],
  );
  await sql(
    `update course_claude_drafts set created_at = date_trunc('day', now()) + interval '9 hours 52 minutes' where course_id = $1`,
    [id],
  );

  // The page open in its pop-up over Design, with Claude's tab beside it.
  await page.goto(`/admin/courses/${id}?stage=design&item=page-why`);
  // The note of what arrived while the designer was away is put off till later, so the page and its draft show.
  await page
    .getByRole("dialog", { name: /^While you were away/ })
    .getByRole("button", { name: "Later", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Why first replies matter" })
    .getByRole("button", { name: /^Claude/ })
    .first()
    .click();
  await expect(page.locator("[data-proposal]")).toContainText("Most start with a quick answer");
  await expect(page.locator("[data-claude-connection]").first()).toHaveText("Connected");
  await page.waitForLoadState("networkidle");
  await shoot(page, "21-course-builder-claude");
  await context.close();
});

test("22 the course builder at review, with the reviewers' comments", async ({ browser }) => {
  await branded(browser);
  // Tall enough for the list of reviewers and their buttons.
  const { context, page } = await signedIn(browser, ADMIN.email, {
    ...WEB,
    viewport: { width: 1440, height: 1180 },
  });
  await page.goto(`/admin/courses/${await courseId("Leading Safe Teams")}?stage=review`);
  await goStage(page, "Review");
  await expect(page.locator("[data-review-comments]")).toContainText("duty manager");
  await page.waitForLoadState("networkidle");
  await shoot(page, "22-course-builder-review");
  await context.close();
});

test("23 the certificate a learner downloads, 24 the sign-in email", async ({ browser }) => {
  await branded(browser);
  const { context, page } = await signedIn(browser, LEARNER.email, WEB);

  // The certificate Amira downloads from her record, with its first page made into a picture. The site here
  // runs at a local address, which the certificate prints for checking it; the picture is made by the same
  // server function with the address an academy's site would have.
  const amira = await personId(LEARNER.email);
  const [cert] = await withDb((db) =>
    db
      .select()
      .from(certificates)
      .where(and(eq(certificates.userId, amira), eq(certificates.courseTitle, "Fire Safety Essentials"))),
  );
  if (!cert) throw new Error("Amira has no certificate.");
  const res = await page.request.get(`/certificates/${cert.id}`);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  const [branding] = await sql<{
    value: { primaryColour: string; primaryTextColour: string; logoKey: string };
  }>(`select value from settings where key = 'branding'`);
  const bytes = await certificatePdf(
    cert,
    { name: "Northfield Academy", ...(branding?.value as NonNullable<typeof branding>["value"]) },
    createDiskStorage("/tmp/os-lms-screens-storage"),
    checkUrlFor("https://learn.northfield.example", cert.number),
  );
  const dir = "/tmp/os-lms-screens-certificate";
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  writeFileSync(`${dir}/certificate.pdf`, bytes);
  execFileSync("qlmanage", ["-t", "-s", "2000", "-o", dir, `${dir}/certificate.pdf`], { stdio: "ignore" });
  copyFileSync(`${dir}/certificate.pdf.png`, `${OUT}/23-certificate.png`);

  // The sign-in email Amira was sent, as her inbox shows it: the email alone, on a plain ground.
  const email = lastEmail(LEARNER.email);
  const body = email?.html.match(/<body[^>]*>([\s\S]*)<\/body>/)?.[1] ?? "";
  expect(body).toContain("Sign in");
  const mail = await browser.newPage({ viewport: { width: 1000, height: 560 }, deviceScaleFactor: 2 });
  await mail.setContent(`<!doctype html><html lang="en-GB"><body style="margin:0;height:100vh;display:grid;place-items:center;background:#eceef2">
    <div style="width:600px;box-sizing:border-box;padding:36px 44px;background:#fff;border-radius:14px;box-shadow:0 1px 2px rgba(16,24,40,.06),0 12px 32px rgba(16,24,40,.08);font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1d2733">${body}</div>
    </body></html>`);
  await mail.screenshot({ path: `${OUT}/24-sign-in-email.png` });
  await mail.close();
  await context.close();
});

test("25 the sign-in page with the academy's welcome", async ({ browser }) => {
  await branded(browser);
  await changeSettings(await personId(ADMIN.email), "welcome", {
    heading: "Welcome to Northfield Academy",
    body: "Training for everyone at Northfield and our partner colleges. Enter your work email address and we'll send you a link to sign in.",
  });
  const context = await browser.newContext(WEB);
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByText("Welcome to Northfield Academy")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shoot(page, "25-sign-in-welcome", { reload: true });
  await context.close();
});

// ---- Branding (26 to 29) and phones (30, 31) ----

const FILES = "tests-screens/files";
/** The phone the pictures are taken on: 390 by 844, three pixels to the point. */
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

/** The two made-up academies, each in its own brand. */
async function academies(browser: Browser): Promise<Record<"northfield" | "harbour", Academy>> {
  return {
    northfield: {
      name: "Northfield Academy",
      colour: "Green",
      logo: await northfieldLogo(browser),
      picture: null,
    },
    harbour: {
      name: "Harbour Skills",
      colour: "Navy",
      logo: await svgToPng(browser, `${FILES}/harbour-skills-logo.svg`, "/tmp/harbour-skills-logo.png", 4),
      picture: await svgToPng(
        browser,
        `${FILES}/harbour-skills-sign-in.svg`,
        "/tmp/harbour-skills-sign-in.png",
      ),
      welcome: {
        heading: "Welcome to Harbour Skills",
        body: "Training for everyone across the port and its partner firms. Enter your work email address and we'll send you a link to sign in.",
      },
    },
  };
}

test("26 Site and branding, 29 its colour row", async ({ browser }) => {
  const { context, page } = await signedIn(browser, ADMIN.email, {
    ...WEB,
    viewport: { width: 1440, height: 1360 },
  });
  await brandAcademy(page, (await academies(browser)).northfield);
  await page.goto("/admin/settings");
  await page.waitForLoadState("networkidle");
  // From the top of the page to the end of the Colour section: the logo, both previews and every colour setting.
  // The site runs at a local address here; the picture shows the address an academy's site would have.
  await page.locator("[data-web-address]").evaluate((el) => {
    el.textContent = "learn.northfield.example";
  });
  await shoot(page, "26-branding-settings");

  // A tight crop of the colour row: its name and readability line, the ready-made colours and Reset to default.
  const around = (p: Page) =>
    p.locator('[data-setting="primaryColour"]').evaluate((row) => {
      const parts = [...row.querySelectorAll(".st-lb > *, .k-bswatches > *, .k-bcolours > *")];
      const r = parts.map((e) => e.getBoundingClientRect());
      const left = Math.min(...r.map((x) => x.left));
      const top = Math.min(...r.map((x) => x.top));
      const right = Math.max(...r.map((x) => x.right));
      const bottom = Math.max(...r.map((x) => x.bottom));
      return { x: left - 14, y: top - 18, width: right - left + 28, height: bottom - top + 26 };
    });
  const snip = await browser.newContext({ ...WEB, deviceScaleFactor: 1200 / (await around(page)).width });
  await snip.addCookies(await context.cookies());
  const p2 = await snip.newPage();
  await p2.goto("/admin/settings");
  await p2.waitForLoadState("networkidle");
  await p2.locator('[data-setting="primaryColour"]').scrollIntoViewIfNeeded();
  for (const scheme of ["light", "dark"] as const) {
    await p2.emulateMedia({ colorScheme: scheme });
    await p2.waitForTimeout(300);
    await p2.screenshot({ path: `${OUT}/29-branding-snippet-${scheme}.png`, clip: await around(p2) });
  }
  await snip.close();
  await context.close();
});

test("27 the learner's Home in two academies' brands, 28 the sign-in page with a picture", async ({
  browser,
}) => {
  const a = await academies(browser);
  for (const [key, academy] of Object.entries(a)) {
    // Each course's picture in the academy's colour and its two neighbours, as courses without a colour of their
    // own take them.
    await courseIcons(academy.colour === "Green" ? "#1D6B4C" : "#1E3A6E");
    const admin = await signedIn(browser, ADMIN.email, WEB);
    await brandAcademy(admin.page, academy);
    await admin.context.close();
    const { context, page } = await signedIn(browser, LEARNER.email, {
      ...WEB,
      viewport: { width: 1440, height: 840 },
    });
    await page.goto("/home");
    await page.waitForLoadState("networkidle");
    await shoot(page, `27-brand-home-${key}`);
    await context.close();
    if (academy.picture) {
      const visitor = await browser.newContext(WEB);
      const signIn = await visitor.newPage();
      await signIn.goto("/");
      await expect(signIn.getByText(academy.welcome?.heading ?? "")).toBeVisible();
      await signIn.waitForLoadState("networkidle");
      await shoot(signIn, `28-brand-signin-${key}`, { reload: true });
      await visitor.close();
    }
  }
  // Back to the sample academy, as the other pictures show it.
  await courseIcons();
  const admin = await signedIn(browser, ADMIN.email, WEB);
  await brandAcademy(admin.page, {
    ...a.northfield,
    welcome: {
      heading: "Welcome to Northfield Academy",
      body: "Training for everyone at Northfield and our partner colleges. Enter your work email address and we'll send you a link to sign in.",
    },
  });
  await admin.context.close();
});

test("30 the learner's Home on a phone, 31 a page of a course on a phone", async ({ browser }) => {
  await branded(browser);
  // The courses in the academy's green, as on its branded Home (in Kanati's blue with SCREENS_BLUE=1).
  await courseIcons(process.env.SCREENS_BLUE === "1" ? undefined : "#1D6B4C");
  const { context, page } = await signedIn(browser, LEARNER.email, PHONE);
  await page.goto("/home");
  await page.waitForLoadState("networkidle");
  await shoot(page, "30-phone-home");
  await page.goto(`/learn/${await courseId("Manual Handling at Work")}?at=page-why`);
  await expect(page.getByRole("button", { name: "Contents" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shoot(page, "31-phone-course-page", { reload: true });
  await context.close();
  await courseIcons();
});

test("40 the learner's Home on a phone in three academies' brands, taken together so they match", async ({
  browser,
}) => {
  const { northfield, harbour } = await academies(browser);
  const ridgeway: Academy = {
    name: "Ridgeway Care Academy",
    colour: "Copper",
    logo: await svgToPng(browser, `${FILES}/ridgeway-care-logo.svg`, "/tmp/ridgeway-care-logo.png", 4),
    picture: null,
  };
  for (const [key, academy, colour] of [
    ["northfield", northfield, "#1D6B4C"],
    ["harbour", harbour, "#1E3A6E"],
    ["ridgeway", ridgeway, "#B4561F"],
  ] as const) {
    // The same Home as picture 30, in this academy's name, logo and colour.
    await courseIcons(colour);
    const admin = await signedIn(browser, ADMIN.email, WEB);
    await brandAcademy(admin.page, academy);
    await admin.context.close();
    const { context, page } = await signedIn(browser, LEARNER.email, PHONE);
    await page.goto("/home");
    await page.waitForLoadState("networkidle");
    await shoot(page, `40-phone-home-${key}`);
    await context.close();
  }
  // Back to the sample academy, as the other pictures show it.
  await courseIcons();
  const admin = await signedIn(browser, ADMIN.email, WEB);
  await brandAcademy(admin.page, {
    ...northfield,
    welcome: {
      heading: "Welcome to Northfield Academy",
      body: "Training for everyone at Northfield and our partner colleges. Enter your work email address and we'll send you a link to sign in.",
    },
  });
  await admin.context.close();
});

test("39 a course's information page on a phone", async ({ browser }) => {
  await branded(browser);
  await courseIcons("#1D6B4C");
  const { context, page } = await signedIn(browser, LEARNER.email, PHONE);
  await page.goto(`/learn/${await courseId("Manual Handling at Work")}/about`);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shoot(page, "39-phone-course-info", { reload: true });
  await context.close();
  await courseIcons();
});

// ---- A learner's route on a phone (32 to 37), and Check before saving (38) ----

test("32 and 33 signing in on a phone", async ({ browser }) => {
  await branded(browser);
  for (const scheme of ["light", "dark"] as const) {
    await sql("delete from request_limits; delete from rate_limit");
    const context = await browser.newContext({ ...PHONE, colorScheme: scheme });
    const page = await context.newPage();
    await page.goto("/");
    await page.getByLabel("Email address").fill(LEARNER.email);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/32-phone-sign-in-${scheme}.png` });
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/33-phone-check-email-${scheme}.png` });
    await context.close();
  }
});

test("34 a final exam question, 35 a course finished, 36 the record, 37 a certificate checked, on a phone", async ({
  browser,
}) => {
  await branded(browser);
  await courseIcons("#1D6B4C");
  const fire = await courseId("Fire Safety Essentials");
  const amira = await personId(LEARNER.email);

  // Amira's Fire Safety Essentials, finished with its certificate, and her record.
  const { context, page } = await signedIn(browser, LEARNER.email, PHONE);
  await page.goto(`/learn/${fire}?at=done`);
  await expect(page.locator("[data-finished]")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shoot(page, "35-phone-course-finished");
  await page.goto("/record");
  await page.waitForLoadState("networkidle");
  await shoot(page, "36-phone-record");
  await context.close();

  // The page a QR code on her certificate opens, for anyone checking it.
  const [cert] = await sql<{ number: string }>(
    `select number from certificates where user_id = $1 and course_title = 'Fire Safety Essentials'`,
    [amira],
  );
  const visitor = await browser.newContext(PHONE);
  const check = await visitor.newPage();
  await check.goto(`/check/${cert?.number}`);
  await check.waitForLoadState("networkidle");
  await shoot(check, "37-phone-certificate-check", { reload: true });
  await visitor.close();

  // A colleague of Amira's part-way through the final exam of Fire Safety Essentials, its pages read.
  const learner = (
    await sql<{ email: string; enrolment: string }>(
      `select u.email, e.id as enrolment from enrolments e join "user" u on u.id = e.user_id
        where e.course_id = $1 and u.id <> $2
          and not exists (select 1 from exam_attempts a where a.user_id = u.id and a.course_id = $1)
        order by u.email limit 1`,
      [fire, amira],
    )
  )[0];
  if (!learner) throw new Error("Nobody else is on Fire Safety Essentials.");
  await sql(
    `update enrolments set status = 'active', completed_at = null, started_at = coalesce(started_at, now() - interval '2 days') where id = $1`,
    [learner.enrolment],
  );
  await sql(
    `insert into item_progress (enrolment_id, item_id)
       select $1, x from unnest(array['page-why', 'page-checks', 'page-scenarios']) x on conflict do nothing`,
    [learner.enrolment],
  );
  const taker = await signedIn(browser, learner.email, PHONE);
  await taker.page.goto(`/learn/${fire}?at=final-exam`);
  await taker.page
    .getByRole("button", { name: /^Start/ })
    .first()
    .click();
  await expect(taker.page.getByText(/Question 1 of/)).toBeVisible();
  await taker.page.getByRole("radio").nth(1).check();
  await taker.page.waitForLoadState("networkidle");
  await shoot(taker.page, "34-phone-exam-question");
  await taker.context.close();
  await courseIcons();
});

test("38 Check before saving, for an enrolment Claude prepared", async ({ browser }) => {
  await branded(browser);
  const admin = await personId(ADMIN.email);
  await switchClaudeOn(admin);
  // What Claude prepares when asked to enrol six new starters on First Aid Awareness, due end of March: few
  // enough that the list and its Save button fit on one screen.
  const firstAid = await courseId("First Aid Awareness");
  const starters = await sql<{ email: string }>(
    `select email from "user" u where u.email like '%@example.com'
       and not exists (select 1 from enrolments e where e.user_id = u.id and e.course_id = $1)
     order by u.created_at desc limit 6`,
    [firstAid],
  );
  const enrol = await prepareEnrolment(admin, {
    courseId: firstAid,
    emails: starters.map((s) => s.email),
    dueDate: "2027-03-31",
  });
  const { context, page } = await signedIn(browser, ADMIN.email, WEB);
  await page.goto(enrol.path);
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shoot(page, "38-claude-check-before-saving");
  await context.close();
});
