import { linkIn, signInEmailsTo } from "./helpers";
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
  sql,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM2 a new person's first visit: the Welcome screen, then Home with their first course", async ({
  page,
}) => {
  const email = address(2, "new");
  const title = "SM2 First course";
  const courseId = await startsWith("a person added today who has never signed in", async () => {
    // Terms of use and a privacy notice each new person accepts, and one required field on the Welcome screen.
    await sql(`delete from policy_versions`);
    await sql(
      `insert into policy_versions (doc, version, body, changes, reaccept)
       values ('terms', 1, 'Be kind to each other.', '', true), ('privacy', 1, 'We keep your learning records.', '', true)`,
    );
    await sql(
      `insert into settings (key, value) values ('profileFields', $1)
       on conflict (key) do update set value = excluded.value`,
      [
        JSON.stringify({
          fields: [
            {
              key: "f-0000a302",
              label: "Employer",
              type: "text",
              help: "",
              options: [],
              format: "",
              required: true,
              unique: false,
              fill: "person",
              personal: false,
              retired: false,
            },
          ],
        }),
      ],
    );
    const userId = await person(email, "Nia Two");
    const id = await course(
      title,
      courseDoc(title, [
        { id: "module-one", title: "Module 1", items: [coursePage("page-one", "First page")] },
      ]),
    );
    await enrol(id, userId);
    return id;
  });

  await click("Open their first sign-in link. The Welcome screen shows.", async () => {
    const before = signInEmailsTo(email).length;
    await page.goto("/");
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect.poll(() => signInEmailsTo(email).length).toBe(before + 1);
    await page.goto(linkIn(signInEmailsTo(email)[before]!));
    await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
  });
  await click(
    "Fill in the required field and tick I accept the terms of use and I have read the privacy notice.",
    async () => {
      await page.getByLabel("Employer (required)").fill("Acme Training");
      await page.getByLabel("I accept the terms of use and I have read the privacy notice").check();
    },
  );
  await click("Select Get started.", async () => {
    await page.getByRole("button", { name: "Get started" }).click();
  });

  await result("Home opens, with their first course under Start here.", async () => {
    await expect(page).toHaveURL(/\/home$/);
    const first = page.locator("[data-carry-on]");
    await expect(first).toContainText("Start here");
    await expect(first).toContainText(title);
    await expect(first.locator(`a[href="/learn/${courseId}"]`).first()).toBeVisible();
  });
});
