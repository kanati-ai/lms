import { addBlock, closePop, pop, saved } from "./builder";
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

const SENTENCE = "Check who is asking every time, before you share anything.";

test("SM42 a designer writes on a page, adds a picture, and finds both there after a reload", async ({
  browser,
}) => {
  const email = address(42, "designer");
  const title = "SM42 Handling customer data";
  const courseId = await startsWith("a designer with a draft course that has one page", async () => {
    await person(email, "Dee Fortytwo", "content-manager");
    return course(
      title,
      courseDoc(title, [
        { id: "module-one", title: "Sharing", items: [coursePage("page-share", "Before you share")] },
      ]),
      "draft",
    );
  });
  const page = await signedIn(browser, email);
  await page.goto(`/admin/courses/${courseId}?stage=design`);
  const open = async () => {
    // After a reload the product opens the page's pop-up again by itself (the address still names the page), so
    // there is then nothing left to select.
    await expect(page.locator("[data-design]")).toBeVisible();
    if ((await pop(page).count()) === 0)
      await page.getByRole("button", { name: "Before you share", exact: true }).first().click();
    await expect(pop(page).getByRole("heading", { name: "Before you share" }).first()).toBeVisible();
  };

  await click("On Design, select the page. It opens in a pop-up.", open);
  await click("Type a sentence in the text block.", async () => {
    await pop(page).getByRole("textbox", { name: "Text", exact: true }).first().fill(SENTENCE);
  });
  await click("From Insert, add a Picture and upload an image.", async () => {
    await addBlock(page, "Picture");
    await pop(page)
      .locator('input[type="file"][id^="img-"]')
      .setInputFiles("tests-e2e/fixtures/review-picture.png");
    await expect(pop(page).locator("img").first()).toBeVisible();
  });
  await click("Close the pop-up and reload the browser.", async () => {
    await saved(page);
    await closePop(page);
    await page.reload();
  });
  await click("Open the page again.", open);

  await result("The sentence and the picture are both there.", async () => {
    await expect(pop(page).getByRole("textbox", { name: "Text", exact: true }).first()).toContainText(
      SENTENCE,
    );
    const picture = pop(page).locator("img").first();
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });
  await page.context().close();
});
