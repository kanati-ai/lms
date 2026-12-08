import { linkIn, signInEmailsTo } from "./helpers";
import {
  address,
  click,
  expect,
  fromAdminMenu,
  ownBrowser,
  person,
  result,
  signedIn,
  sql,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM71 an administrator adds a person, who can then sign in", async ({ browser }) => {
  const admin = address(71, "admin");
  const email = address(71, "new");
  await startsWith("an administrator, and an email address that has no account", async () => {
    await person(admin, "Ada Seventyone", "admin");
    await sql(`delete from "user" where email = $1`, [email]);
  });
  const page = await signedIn(browser, admin);
  await page.goto("/admin");
  const form = page.getByRole("region", { name: "Add a person" });

  await click("Select People, then Add people and Add person.", async () => {
    await fromAdminMenu(page, "People");
    await page.getByRole("button", { name: "Add people" }).click();
    await page.getByRole("link", { name: "Add person", exact: true }).click();
    await expect(form).toBeVisible();
  });
  await click("Enter the Name and Email address, choose the User type and select Review.", async () => {
    await form.getByLabel("Name", { exact: true }).fill("Nora Seventyone");
    await form.getByLabel("Email address", { exact: true }).fill(email);
    await form.getByLabel("User type", { exact: true }).selectOption("learner");
    await form.getByRole("button", { name: "Review" }).click();
  });
  await click("Select Add person.", async () => {
    await page.getByRole("button", { name: "Add person", exact: true }).click();
    await expect(page.getByText("Nora Seventyone added")).toBeVisible();
  });
  const theirs = await ownBrowser(browser);
  await click("The new person asks for a sign-in link and opens it.", async () => {
    const before = signInEmailsTo(email).length;
    await theirs.goto("/");
    await theirs.getByLabel("Email address").fill(email);
    await theirs.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect.poll(() => signInEmailsTo(email).length).toBe(before + 1);
    await theirs.goto(linkIn(signInEmailsTo(email)[before]!));
  });

  await result("The new person is signed in.", async () => {
    await expect(theirs).toHaveURL(/\/(home|welcome)/);
    await expect(theirs.getByText("Nora Seventyone").first()).toBeVisible();
  });
  await theirs.context().close();
  await page.context().close();
});
