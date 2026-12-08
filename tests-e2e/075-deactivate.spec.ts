import {
  address,
  asksForLinkAndGetsNone,
  click,
  expect,
  findPerson,
  fromAdminMenu,
  person,
  result,
  signedIn,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM75 an administrator deactivates a person, who is signed out and sent no sign-in link", async ({
  browser,
}) => {
  const admin = address(75, "admin");
  const email = address(75, "learner");
  await startsWith("an administrator, and a learner who is signed in on their own browser", async () => {
    await person(admin, "Ada Seventyfive", "admin");
    await person(email, "Liv Seventyfive");
  });
  const theirs = await signedIn(browser, email);
  const page = await signedIn(browser, admin);
  await page.goto("/admin");

  await click("Select People and tick the learner.", async () => {
    await fromAdminMenu(page, "People");
    await findPerson(page, "Liv Seventyfive");
    await page.getByLabel("Select Liv Seventyfive").check();
  });
  await click("Select Deactivate in the panel, then Apply.", async () => {
    await page.getByRole("region", { name: "Actions" }).getByRole("button", { name: "Deactivate" }).click();
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText("Saved: Deactivated 1 person.")).toBeVisible();
  });
  let signedOut = false;
  await click("The learner opens a page, then asks for a sign-in link.", async () => {
    await theirs.goto("/record");
    signedOut = await theirs
      .getByRole("heading", { name: "Sign in" })
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    await asksForLinkAndGetsNone(browser, theirs, email, admin);
  });

  await result("The learner is signed out, and no sign-in link is sent to them.", async () => {
    expect(signedOut, "the learner's own browser shows the sign-in page").toBe(true);
  });
  await theirs.context().close();
  await page.context().close();
});
