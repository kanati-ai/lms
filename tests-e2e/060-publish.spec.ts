import {
  address,
  click,
  course,
  courseDoc,
  coursePage,
  expect,
  person,
  result,
  signedIn,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM60 a designer publishes a course and a learner chosen to get it can open it", async ({ browser }) => {
  const designer = address(60, "designer");
  const learner = address(60, "learner");
  const title = "SM60 Fire safety";
  const courseId = await startsWith(
    "a designer with a course ready to publish, and a learner chosen to get it",
    async () => {
      await person(designer, "Dan Sixty", "content-manager");
      await person(learner, "Lou Sixty");
      // Approved by its reviewers and waiting to be published; open to everyone on the site to start.
      return course(
        title,
        courseDoc(
          title,
          [{ id: "module-one", title: "Alarms", items: [coursePage("page-alarm", "When the alarm sounds")] }],
          {
            selfEnrol: true,
          },
        ),
        "approved",
      );
    },
  );

  await click("On the course's Publish stage, select Publish version 1.", async () => {
    const page = await signedIn(browser, designer);
    await page.goto(`/admin/courses/${courseId}?stage=publish`);
    await page.getByRole("button", { name: "Publish version 1" }).click();
    await expect(page.getByText("Published as version 1.")).toBeVisible();
    await page.context().close();
  });
  const page = await signedIn(browser, learner);
  await click("The learner signs in and opens the course.", async () => {
    await page.getByRole("link", { name: "Catalogue", exact: true }).first().click();
    await page.getByRole("button", { name: `Start: ${title}` }).click();
  });

  await result("The learner can open the course.", async () => {
    await expect(page).toHaveURL(new RegExp(`/learn/${courseId}`));
    await expect(page.getByRole("heading", { name: "When the alarm sounds", level: 1 })).toBeVisible();
  });
  await page.context().close();
});
