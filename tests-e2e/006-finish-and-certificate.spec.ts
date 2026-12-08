import {
  address,
  click,
  course,
  courseDoc,
  coursePage,
  downloaded,
  enrol,
  expect,
  person,
  result,
  signedIn,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM6 a learner finishes a course and gets their certificate", async ({ browser }) => {
  const email = address(6, "learner");
  const title = "SM6 Working at height";
  const courseId = await startsWith(
    "a learner one page from the end of a course that gives a certificate",
    async () => {
      const userId = await person(email, "Sid Six");
      const id = await course(
        title,
        courseDoc(
          title,
          [
            {
              id: "module-one",
              title: "Ladders",
              items: [
                coursePage("page-why", "Why falls happen"),
                coursePage("page-ladder", "Setting up a ladder"),
              ],
            },
          ],
          { certificate: true },
        ),
      );
      await enrol(id, userId, ["page-why"]);
      return id;
    },
  );
  const page = await signedIn(browser, email);
  let pdf = "";

  await click("Read to the end of the last page.", async () => {
    await page.locator(`[data-carry-on] a[href="/learn/${courseId}"]`).first().click();
    await expect(page.getByRole("heading", { name: "Setting up a ladder", level: 1 })).toBeVisible();
    await page.getByText("Setting up a ladder: what to know.").scrollIntoViewIfNeeded();
  });
  await click("Select See your certificate.", async () => {
    await page.getByRole("link", { name: "See your certificate" }).first().click();
  });
  await click("Select Download your certificate (PDF).", async () => {
    pdf = await downloaded(page, () =>
      page.getByRole("link", { name: "Download your certificate (PDF)" }).click(),
    );
  });
  await click("Open Record.", async () => {
    await page.goto("/record");
  });

  await result("The certificate downloads, and the course is on Record as completed.", async () => {
    expect(pdf, "the certificate is a PDF file").toBe("%PDF-");
    const row = page
      .getByRole("list", { name: "Completed courses" })
      .getByRole("listitem")
      .filter({ hasText: title });
    await expect(row).toContainText("Completed");
  });
  await page.context().close();
});
