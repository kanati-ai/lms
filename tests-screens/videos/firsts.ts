import type { Page } from "@playwright/test";
import { sql } from "../db";
import { done } from "./from-guide";
import { ADMIN, LEAD, REVIEWER } from "../seed";
import type { Video } from "../video.spec";

/**
 * The first video for course designers, group managers, reviewers and reporters (decision 0103): each on the
 * Northfield sample as it is today, signed in as someone of that kind, changing nothing the guides rely on.
 */

const menu = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** Opens a page from a section of the menu: the section first, if its pages are not showing. */
async function fromMenu(
  d: Parameters<Video["play"]>[0],
  page: Page,
  section: string,
  name: string,
  word: string,
) {
  // A section the person sees only one page of is that page's own link.
  const only = menu(page).getByRole("link", { name, exact: true }).first();
  if (await only.isVisible()) {
    await d.click(only, word);
    await page.waitForLoadState("networkidle");
    return;
  }
  const group = menu(page)
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: section }) })
    .first();
  const link = group.getByRole("link", { name, exact: true }).first();
  if (!(await link.isVisible())) await d.click(group.locator("summary").first(), word);
  await d.click(link, word);
  await page.waitForLoadState("networkidle");
}

/** Someone who only sees reports, made for the reporter's video. */
export const REPORTER = { name: "Ruth Bell", email: "ruth.bell@northfield.example" };

const startCourse: Video = {
  id: "AUT-CRS-HT-01",
  as: ADMIN,
  start: "/admin",
  async play(d, page, line) {
    await sql("delete from courses where title = 'Handling Customer Data'");
    // This video does the how-to itself: the later videos do not do it again, so there is one such course.
    done.add("AUT-CRS-HT-01");
    await d.say(line("01-opening"));
    await d.say(line("02-open"), async () => {
      await fromMenu(d, page, "Courses", "Courses", "“Courses”");
      await d.click(page.getByRole("link", { name: "New course" }).first(), "“New course”");
      await page.getByRole("heading", { name: "How would you like to begin?" }).waitFor();
    });
    await d.say(line("03-choose"), async () => {
      const from = page.locator("#start-shape");
      await d.click(from, "“Blank course”", (t) => t.selectOption({ label: "Blank course" }));
      await d.click(page.getByRole("button", { name: "Start from scratch" }).first(), "“Start from scratch”");
      await page.getByRole("dialog", { name: "How do you want to build this course?" }).waitFor();
      await d.show(page.getByRole("dialog", { name: "How do you want to build this course?" }), "import");
    });
    await d.say(line("04-how"), async () => {
      await d.show(
        page.getByRole("dialog", { name: "How do you want to build this course?" }),
        "by yourself",
      );
      await d.click(page.getByRole("button", { name: "Start building" }).first(), "“Start building”");
      await page.getByRole("heading", { name: "The course" }).waitFor();
    });
    await d.say(line("05-title"), async () => {
      await d.show(page.locator("#stages").first(), "“Design”");
      await d.type(page.getByLabel("Title", { exact: true }).first(), "Handling Customer Data", "title");
      await page.getByText("All changes saved").first().waitFor();
      await d.show(page.getByText("All changes saved").first(), "saved");
    });
    await d.say(line("06-next"), async () => {
      await d.show(page.locator("#stage-review").first(), "“Review”");
      await d.show(page.locator("#stage-publish").first(), "“Publish”");
    });
  },
};

const addToGroup: Video = {
  id: "LED-PEO-HT-01",
  as: LEAD,
  start: "/home",
  async play(d, page, line) {
    await sql("delete from \"user\" where email = 'nadia.osei@northfield.example'");
    await d.say(line("01-opening"));
    await d.say(line("02-open"), async () => {
      await d.click(menu(page).getByRole("link", { name: "People", exact: true }).first(), "“People”");
      await page.waitForLoadState("networkidle");
      await d.show(
        menu(page).locator("details, [role=group]").filter({ hasText: "Your group" }).first(),
        "“Your group”",
      );
      await d.click(page.getByRole("button", { name: "Add person" }).first(), "“Add person”");
    });
    const dialog = page.getByRole("dialog").filter({ hasText: "Add a person to" }).first();
    await d.say(line("03-details"), async () => {
      await d.type(dialog.getByLabel("Name", { exact: true }), "Nadia Osei", "name");
      await d.type(
        dialog.getByLabel("Email address", { exact: true }),
        "nadia.osei@northfield.example",
        "email",
      );
    });
    await d.say(line("04-add"), async () => {
      await d.click(dialog.getByRole("button", { name: /^Add to / }).first(), "“Add to”");
      await page
        .getByText(/1 person added to/)
        .first()
        .waitFor();
      await d.show(page.getByText(/1 person added to/).first(), "straight away");
    });
    await d.say(line("05-list"), async () => {
      await d.click(page.getByRole("link", { name: "Nadia Osei" }).first(), "Choose them");
      await page.waitForTimeout(500);
      await d.show(page.locator(".k-rp").first(), "panel");
    });
    await d.say(line("06-welcome"), async () => {
      await d.show(
        page.locator(".k-rp").getByRole("button", { name: "Send the welcome email" }).first(),
        "“Send the welcome",
      );
      await d.show(
        page.locator(".k-rp").getByRole("button", { name: "Send a sign-in link" }).first(),
        "“Send a sign-in",
      );
      await d.show(page.getByRole("columnheader", { name: "Welcome email" }).first(), "column");
    });
    await d.say(line("07-many"), async () => {
      await d.show(page.getByRole("link", { name: "Add several people" }).first(), "“Add several");
    });
  },
};

const review: Video = {
  id: "REV-REV-HT-01",
  as: REVIEWER,
  start: "/home",
  async play(d, page, line) {
    await d.say(line("01-opening"));
    await d.say(line("02-open"), async () => {
      await fromMenu(d, page, "Courses", "Reviews", "“Reviews”");
      await d.show(page.getByText(/Waiting for me/).first(), "“Waiting for me”");
      await d.click(page.getByRole("link", { name: "Leading Safe Teams" }).first(), "Select the course");
      await d.click(page.getByRole("link", { name: "Open the review" }).first(), "“Open the review”");
      await page.getByRole("heading", { name: "Leading Safe Teams" }).first().waitFor();
    });
    await d.say(line("03-overview"), async () => {
      await d.show(
        page
          .getByRole("link", { name: /^Overview/ })
          .or(page.getByRole("heading", { name: /Overview/ }))
          .first(),
        "“Overview”",
      );
      await d.show(page.locator('#review-pages, button[aria-controls="review-pages"]').first(), "The list");
      await d.show(page.getByRole("link", { name: /^Your decision/ }).first(), "“Your decision”");
    });
    await d.say(line("04-start"), async () => {
      await d.click(page.getByRole("link", { name: "Start reviewing" }).first(), "“Start reviewing”");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("05-comment"), async () => {
      await d.click(page.getByRole("button", { name: "Comment on this heading" }).first(), "comment button");
      await d.type(
        page.getByLabel("Your comment").first(),
        "Could the heading say who this applies to?",
        "write",
      );
      await d.click(page.getByRole("button", { name: "Add comment" }).first(), "“Add comment”");
      await page.getByText("Could the heading say who this applies to?").first().waitFor();
    });
    await d.say(line("06-pinned"), async () => {
      await d.show(page.getByText("Could the heading say who this applies to?").first(), "“Comments”");
    });
    await d.say(line("07-next"), async () => {
      await d.show(page.getByRole("button", { name: /Checked, next/ }).first(), "“Checked, next”");
    });
  },
};

const report: Video = {
  id: "REP-RPT-HT-01",
  as: REPORTER,
  start: "/home",
  async setup() {
    await sql(
      `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
       values (gen_random_uuid(), $1, $2, true, 'reporter', now(), now()) on conflict do nothing`,
      [REPORTER.name, REPORTER.email],
    );
  },
  async play(d, page, line) {
    await d.say(line("01-opening"));
    await d.say(line("02-open"), async () => {
      const reports = menu(page).getByRole("link", { name: "Reports", exact: true }).first();
      if (await reports.isVisible()) await d.click(reports, "“Reports”");
      else await fromMenu(d, page, "Reports", "Reports", "“Reports”");
      await page.waitForLoadState("networkidle");
      await d.click(
        page.getByRole("navigation", { name: "Reports" }).getByRole("link", { name: "Learners" }).first(),
        "“Learners”",
      );
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-filter"), async () => {
      await d.show(page.getByLabel("Choose what the report shows").first(), "filters");
      await d.click(page.getByRole("button", { name: "Apply" }).first(), "“Apply”");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("04-read"), async () => {
      await d.show(page.getByRole("table").first(), "report shows");
    });
    await d.say(line("05-export"), async () => {
      await d.click(
        page.getByRole("button", { name: "Export to spreadsheet" }).first(),
        "“Export to spreadsheet”",
      );
      await d.show(page.getByRole("button", { name: /Download for AI/ }).first(), "“Download for AI”");
    });
  },
};

export const firstVideos: Video[] = [startCourse, addToGroup, review, report];
