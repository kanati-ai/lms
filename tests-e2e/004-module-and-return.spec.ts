import { contents, nextLesson } from "./helpers";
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
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM4 a learner works through a module, leaves, and comes back to the same place", async ({
  browser,
}) => {
  const email = address(4, "learner");
  const title = "SM4 Manual handling";
  const courseId = await startsWith("a learner enrolled on a course of two modules", async () => {
    const userId = await person(email, "Fay Four");
    const id = await course(
      title,
      courseDoc(title, [
        {
          id: "module-one",
          title: "Lifting",
          items: [coursePage("page-lift", "Before you lift", "marked"), coursePage("page-carry", "Carrying")],
        },
        {
          id: "module-two",
          title: "Afterwards",
          items: [
            coursePage("page-store", "Putting it down"),
            coursePage("page-report", "Reporting a strain"),
          ],
        },
      ]),
    );
    await enrol(id, userId);
    return id;
  });
  let page = await signedIn(browser, email);
  const openFromHome = async () => {
    await page.locator(`[data-carry-on] a[href="/learn/${courseId}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/learn/${courseId}`));
  };

  await click("Open the course from Home.", async () => {
    await openFromHome();
    await expect(page.getByRole("heading", { name: "Before you lift", level: 1 })).toBeVisible();
  });
  await click("Go through Module 1 with Next, selecting Mark as done where a page has it.", async () => {
    await page.getByRole("button", { name: "Mark as done" }).click();
    await expect(page.locator("[data-marked-done]")).toBeVisible();
    await nextLesson(page, page.getByRole("link", { name: /^Next/ }));
    await expect(page.getByRole("heading", { name: "Carrying", level: 1 })).toBeVisible();
  });
  await click("Select Finish Module 1.", async () => {
    await page.getByRole("link", { name: "Finish Module 1" }).click();
    await expect(page.getByRole("heading", { name: "Carrying", level: 1 })).toBeHidden();
  });
  await click("Close the browser, sign in again and open the course.", async () => {
    await page.context().close();
    page = await signedIn(browser, email);
    await openFromHome();
  });

  await result(
    "The course opens at the next page not yet done, and every page they did is still ticked.",
    async () => {
      await expect(page.getByRole("heading", { name: "Putting it down", level: 1 })).toBeVisible();
      const list = await contents(page);
      await expect(list.getByRole("link", { name: /^Done: Before you lift/ })).toBeVisible();
      await expect(list.getByRole("link", { name: /^Done: Carrying/ })).toBeVisible();
    },
  );
  await page.context().close();
});
