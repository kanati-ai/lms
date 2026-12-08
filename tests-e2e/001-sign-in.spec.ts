import { linkIn, signInEmailsTo } from "./helpers";
import { address, click, expect, person, result, startSmoke, startsWith, test } from "./smoke";

startSmoke(test);

test("SM1 a learner signs in with an emailed link and reaches the page they asked for", async ({ page }) => {
  const email = address(1, "learner");
  await startsWith("a learner with an account, signed out", () => person(email, "Sam One"));

  await click("Open the address of their Record page. The sign-in page shows.", async () => {
    await page.goto("/record");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
  const before = signInEmailsTo(email).length;
  await click("Enter their email address and select Email me a sign-in link.", async () => {
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect.poll(() => signInEmailsTo(email).length).toBe(before + 1);
  });
  await click("Open the link in the email.", async () => {
    await page.goto(linkIn(signInEmailsTo(email)[before]!));
  });

  await result("They are signed in and on their Record page.", async () => {
    await expect(page).toHaveURL(/\/record$/);
    await expect(page.getByRole("heading", { name: "Record", level: 1 })).toBeVisible();
  });
});
