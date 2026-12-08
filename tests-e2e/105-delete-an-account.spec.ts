import {
  address,
  asksForLinkAndGetsNone,
  click,
  expect,
  findPerson,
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

test("SM105 an administrator deletes a person's account on request, and they can no longer sign in", async ({
  browser,
}) => {
  const admin = address(105, "admin");
  const email = address(105, "learner");
  await startsWith(
    "an administrator, and a learner who has asked for their account to be deleted",
    async () => {
      await person(admin, "Ada Onehundredfive", "admin");
      const userId = await person(email, "Dell Onehundredfive");
      await sql(`insert into deletion_requests (user_id) values ($1)`, [userId]);
    },
  );
  const page = await signedIn(browser, admin);
  await page.goto("/admin");

  await click("Select People, choose the learner, then Open full page and Notes and record.", async () => {
    await fromAdminMenu(page, "People");
    await findPerson(page, "Dell Onehundredfive");
    // Their line in the list, not the note above it that says they have asked.
    await page
      .getByRole("table", { name: "People" })
      .getByRole("link", { name: "Dell Onehundredfive", exact: true })
      .click();
    await page.getByRole("link", { name: "Open full page" }).click();
    await page.getByRole("link", { name: "Notes and record" }).click();
  });
  await click("Select the delete button that names them.", async () => {
    await page
      .getByRole("region", { name: "Data protection" })
      .getByRole("button", { name: "Delete Dell's account" })
      .click();
  });
  await click("Type their email address and select Delete the account.", async () => {
    const dialog = page.getByRole("dialog", { name: "Delete Dell Onehundredfive's account?" });
    await dialog.getByLabel("Type their email address to confirm").fill(email);
    await dialog.getByRole("button", { name: "Delete the account" }).click();
    await expect(page.getByText("Deleted. Their learning records are kept")).toBeVisible();
  });
  const theirs = await ownBrowser(browser);
  await click("The learner asks for a sign-in link.", async () => {
    await asksForLinkAndGetsNone(browser, theirs, email, admin);
  });

  await result("The learner is no longer in People, and no sign-in link is sent to them.", async () => {
    await page.goto("/admin/people");
    await findPerson(page, "Dell Onehundredfive");
    await expect(page.getByText("Nobody matches.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Dell Onehundredfive", exact: true })).toHaveCount(0);
  });
  await theirs.context().close();
  await page.context().close();
});
