import { openAccountMenu } from "./helpers";
import {
  address,
  click,
  expect,
  person,
  result,
  shown,
  signedIn,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM115 a learner signs out, and Back or their own address shows nothing of theirs", async ({
  browser,
}) => {
  const email = address(115, "learner");
  await startsWith("a learner, signed in", () => person(email, "Una Onefifteen"));
  const page = await signedIn(browser, email);
  let afterBack = "";

  await click("Open Account and select Sign out.", async () => {
    await (await openAccountMenu(page)).getByRole("link", { name: "My profile" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.locator("main").getByRole("button", { name: "Sign out" }).last().click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible({ timeout: 60_000 });
  });
  await click("Press the browser's Back button, then open the address of their Record page.", async () => {
    await page.goBack();
    afterBack = await shown(page);
    await page.goto("/record");
  });

  await result("They are asked to sign in, and nothing of theirs is shown.", async () => {
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(afterBack, "the page Back led to").not.toContain("Una Onefifteen");
    expect(afterBack, "the page Back led to").not.toContain(email);
    await expect(page.getByText("Una Onefifteen")).toHaveCount(0);
  });
  await page.context().close();
});
