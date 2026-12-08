import { goStage } from "./builder";
import {
  address,
  click,
  course,
  courseDoc,
  coursePage,
  expect,
  fromAdminMenu,
  person,
  result,
  signedIn,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM88 an administrator enrols a person on a course, and it is on their Home", async ({ browser }) => {
  const admin = address(88, "admin");
  const email = address(88, "learner");
  const title = "SM88 Food hygiene";
  const courseId = await startsWith(
    "an administrator, a published course and a person who is not on it",
    async () => {
      await person(admin, "Ada Eightyeight", "admin");
      await person(email, "Lee Eightyeight");
      return course(
        title,
        courseDoc(title, [
          { id: "module-one", title: "Clean hands", items: [coursePage("page-hands", "Washing your hands")] },
        ]),
      );
    },
  );
  const page = await signedIn(browser, admin);
  await page.goto("/admin");

  await click("Open the course from Courses, go to Publish and select Learners and enrolment.", async () => {
    await fromAdminMenu(page, "Courses");
    await page.getByRole("link", { name: title, exact: true }).first().click();
    await page.getByRole("link", { name: /^Open/ }).first().click();
    await goStage(page, "Publish");
    await page.getByRole("link", { name: "Learners and enrolment" }).click();
    await expect(page.getByRole("heading", { name: `${title}: learners` })).toBeVisible();
  });
  await click("Select Enrol people, enter the person's email address and select Enrol.", async () => {
    const dialog = page.getByRole("dialog", { name: `Enrol people on ${title}` });
    await page.getByRole("button", { name: "Enrol people" }).first().click();
    await dialog.getByLabel("Email addresses").fill(email);
    await dialog.getByRole("button", { name: "Enrol", exact: true }).click();
    await expect(page.getByText("1 person enrolled.")).toBeVisible();
  });
  const theirs = await signedIn(browser, email);

  await result("The course is on the person's Home, and it opens.", async () => {
    await expect(theirs.locator("[data-carry-on]")).toContainText(title);
    await theirs.locator(`[data-carry-on] a[href="/learn/${courseId}"]`).first().click();
    await expect(theirs.getByRole("heading", { name: "Washing your hands", level: 1 })).toBeVisible();
  });
  await theirs.context().close();
  await page.context().close();
});
