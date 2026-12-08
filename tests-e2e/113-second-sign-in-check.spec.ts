import { passCheck } from "./check";
import { linkIn, signInEmailsTo } from "./helpers";
import {
  address,
  click,
  expect,
  ownBrowser,
  person,
  result,
  signedIn,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM113 an administrator signs in with their emailed link and the code from their app", async ({
  browser,
}) => {
  const email = address(113, "admin");
  await startsWith("an administrator who has their authenticator app set up", async () => {
    await person(email, "Ada Onethirteen", "admin");
    // Their first sign-in, where the app is set up; this journey is the sign-in after it.
    const first = await signedIn(browser, email);
    await first.context().close();
  });
  const page = await ownBrowser(browser);

  await click("Open their sign-in link. Enter your sign-in code shows.", async () => {
    const before = signInEmailsTo(email).length;
    await page.goto("/");
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect.poll(() => signInEmailsTo(email).length).toBe(before + 1);
    await page.goto(linkIn(signInEmailsTo(email)[before]!));
    await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  });
  await click("Enter the code from the app and select Sign in.", async () => {
    // The code the app would show now, worked out from the key the site keeps for them (tests-e2e/check.ts).
    await passCheck(page, email);
  });

  await result("They are signed in and can open administration.", async () => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  });
  await page.context().close();
});
