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

test("SM3 a learner finds a course in the catalogue and starts it", async ({ browser }) => {
  const email = address(3, "learner");
  const title = "SM3 Ladders and stepladders";
  const courseId = await startsWith(
    "a learner signed in, and a published course anyone may start",
    async () => {
      await person(email, "Tess Three");
      return course(
        title,
        courseDoc(
          title,
          [{ id: "module-one", title: "Module 1", items: [coursePage("page-one", "Choosing a ladder")] }],
          {
            selfEnrol: true,
          },
        ),
      );
    },
  );
  const page = await signedIn(browser, email);

  await click("Select Catalogue in the menu.", async () => {
    await page.getByRole("link", { name: "Catalogue", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Catalogue", level: 1 })).toBeVisible();
  });
  await click("Select Start on the course's card.", async () => {
    await page.getByRole("button", { name: `Start: ${title}` }).click();
  });

  await result("The course opens, ready to begin.", async () => {
    await expect(page).toHaveURL(new RegExp(`/learn/${courseId}`));
    await expect(page.getByRole("heading", { name: "Choosing a ladder", level: 1 })).toBeVisible();
  });
  await page.context().close();
});
