import { test } from "@playwright/test";
import { shoot, signedIn } from "./helpers";
import { ADMIN } from "./seed";

// The Northfield sample's pictures: not taken on the demo data (SCREENS_DATA=demo, 03-website.spec.ts).
test.skip(process.env.SCREENS_DATA === "demo", "These pictures use the Northfield sample.");

// The administrator dashboard (10-admin-dashboard) is left out until its new look is signed off.
test("people, groups and reports", async ({ browser }) => {
  const { context, page } = await signedIn(browser, ADMIN.email);
  await page.goto("/admin/people");
  await shoot(page, "08-people");
  await page.goto("/admin/groups");
  await shoot(page, "08-groups");
  await page.goto("/admin/reports");
  await shoot(page, "11-reports");
  await context.close();
});
