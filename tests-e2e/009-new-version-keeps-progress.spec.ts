import { closePop, pop, saved } from "./builder";
import { contents } from "./helpers";
import {
  address,
  click,
  course,
  courseDoc,
  coursePage,
  enrol,
  expect,
  person,
  result,
  signedIn,
  sql,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM9 a new version of a course keeps what a learner has done and where they were", async ({
  browser,
}) => {
  const designer = address(9, "designer");
  const learner = address(9, "learner");
  const title = "SM9 First aid awareness";
  const courseId = await startsWith(
    "a learner who has finished Module 1 of a course and is part-way through Module 2",
    async () => {
      await person(designer, "Des Nine", "content-manager");
      const userId = await person(learner, "Nell Nine");
      // A site where a course may be published once its checks are done, so the designer can publish alone.
      await sql(
        `insert into settings (key, value) values ('courseReview', '{"rule":"none"}')
         on conflict (key) do update set value = excluded.value`,
      );
      const id = await course(
        title,
        courseDoc(title, [
          {
            id: "module-one",
            title: "First steps",
            items: [coursePage("page-danger", "Check for danger"), coursePage("page-call", "Call for help")],
          },
          {
            id: "module-two",
            title: "While you wait",
            items: [coursePage("page-airway", "Open the airway"), coursePage("page-stay", "Stay with them")],
          },
        ]),
      );
      await enrol(id, userId, ["page-danger", "page-call", "page-airway"]);
      return id;
    },
  );

  await click("The designer changes a page and publishes version 2.", async () => {
    const page = await signedIn(browser, designer);
    await page.goto(`/admin/courses/${courseId}?stage=design`);
    await page.getByRole("button", { name: "Check for danger", exact: true }).first().click();
    await pop(page)
      .getByRole("textbox", { name: "Text", exact: true })
      .first()
      .fill("Look for traffic, fire and live wires first.");
    await saved(page);
    await closePop(page);
    await page.goto(`/admin/courses/${courseId}?stage=publish`);
    await page.getByRole("button", { name: "Publish version 2" }).click();
    await expect(page.getByText("Published as version 2.")).toBeVisible();
    await page.context().close();
  });
  const page = await signedIn(browser, learner);
  await click("The learner opens the course from Home.", async () => {
    await page.locator(`[data-carry-on] a[href="/learn/${courseId}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/learn/${courseId}`));
  });

  await result(
    "Every page the learner had done is still done, and they carry on from where they were.",
    async () => {
      await expect(page.getByRole("heading", { name: "Stay with them", level: 1 })).toBeVisible();
      const list = await contents(page);
      for (const done of ["Check for danger", "Call for help", "Open the airway"])
        await expect(list.getByRole("link", { name: new RegExp(`^Done: ${done}`) })).toBeVisible();
    },
  );
  await page.context().close();
});
