import { passCheck } from "./check";
import { linkIn, signInEmailsTo } from "./helpers";
import type { Page } from "./ready";
import {
  address,
  click,
  expect,
  fromAdminMenu,
  ownBrowser,
  person,
  result,
  sql,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

/** Asks for a sign-in link as the person does and opens it. */
async function opensTheirLink(page: Page, email: string) {
  const before = signInEmailsTo(email).length;
  await page.goto("/");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect.poll(() => signInEmailsTo(email).length).toBe(before + 1);
  await page.goto(linkIn(signInEmailsTo(email)[before]!));
}

test("SM125 a new site's first administrator sets it up, and the first learner gets in", async ({
  browser,
}) => {
  const admin = address(125, "admin");
  const email = address(125, "learner");
  await startsWith(
    "a brand new site: its first administrator, and one learner they have added; nothing is published yet",
    async () => {
      await sql(`delete from policy_acceptances`);
      await sql(`delete from policy_versions`);
      await person(admin, "Ada Onetwentyfive", "admin");
      await person(email, "Lena Onetwentyfive");
    },
  );
  const page = await ownBrowser(browser);

  await click("The administrator signs in and sets up the second sign-in check.", async () => {
    await opensTheirLink(page, admin);
    await expect(page.getByRole("heading", { name: "Set up multi-factor authentication" })).toBeVisible();
    // The code their app would show, from the key on the page (tests-e2e/check.ts).
    await passCheck(page, admin);
  });
  await click("The administrator publishes the terms of use and the privacy notice.", async () => {
    for (const [name, text] of [
      ["Terms of use", "Be kind to each other, and keep your sign-in to yourself."],
      ["Privacy notice", "We keep your learning records to run your training."],
    ] as const) {
      await page.goto("/admin");
      await fromAdminMenu(page, "Settings");
      await page.getByRole("link", { name: "Terms and privacy" }).first().click();
      await page.getByRole("region", { name }).getByRole("link", { name: "Write the first version" }).click();
      await page.getByLabel("The text").fill(text);
      await page.getByRole("button", { name: "Publish version 1" }).click();
      // Publishing asks the administrator to accept it too, before anything else.
      const carryOn = page.getByRole("button", { name: /^(Continue|Get started)$/ });
      await expect(carryOn).toBeVisible();
      for (const box of await page.getByRole("checkbox").all()) await box.check();
      await carryOn.click();
      await expect(page).toHaveURL(/\/admin\/terms/);
    }
  });
  const theirs = await ownBrowser(browser);
  await click("The learner opens their sign-in link.", async () => {
    await opensTheirLink(theirs, email);
  });

  await result("The learner reaches the Welcome screen.", async () => {
    await expect(theirs).toHaveURL(/\/welcome/);
    await expect(theirs.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
  });
  await theirs.context().close();
  await page.context().close();
});
