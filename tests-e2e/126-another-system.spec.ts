import { baseURL } from "../playwright.config";
import { type Receiver, startReceiver } from "../tests/fixtures/webhook-receiver";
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
  sql,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

// The one integration journey every release checks (decision 0098, 1.0.0-beta.4): an outside system, such as an HR
// system, puts a person on a course through the API, and the site tells that system when the person finishes. The
// outside system is a stand-in on this computer that checks each message's signature.
startSmoke(test);

const PORT = Number(new URL(baseURL).port) + 26;
let receiver: Receiver | null = null;

async function clean() {
  await sql("delete from settings where key = 'webhooks'");
  await sql("delete from webhook_messages");
  await sql("delete from webhook_attempts");
  await sql("delete from webhook_state");
  await sql("delete from site_secrets where key like 'webhooks:%'");
  await sql("delete from integration_idempotency");
  await sql("delete from integration_enrolments");
  await sql("delete from integration_people");
  await sql("delete from integration_calls");
  await sql("delete from integration_connections");
}

test.beforeAll(async () => {
  await clean();
  receiver = await startReceiver(PORT);
});
test.afterAll(async () => {
  await receiver?.close();
  await clean();
});

test("SM126 another system enrols a person through the API and is told when they finish", async ({
  browser,
}) => {
  const r = receiver as Receiver;
  const admin = address(126, "admin");
  const email = address(126, "learner");
  const title = "SM126 Fire safety";
  const courseId = await startsWith(
    "an administrator, a learner, a published course the learner is not on, and an outside system that will receive the site's messages",
    async () => {
      await person(admin, "Ada Onetwentysix", "admin");
      await person(email, "Lee Onetwentysix");
      return course(
        title,
        courseDoc(title, [
          {
            id: "module-one",
            title: "Fire exits",
            items: [coursePage("page-exits", "Finding the fire exits")],
          },
        ]),
      );
    },
  );
  const page = await signedIn(browser, admin);
  await page.goto("/admin");
  let key = "";

  await click(
    "Open Settings, Integrations, Let other systems in; make a connection named HR system and copy its key.",
    async () => {
      await fromAdminMenu(page, "Settings");
      await page.getByRole("link", { name: "Integrations" }).first().click();
      await page.getByRole("link", { name: "Set up let other systems in" }).click();
      await page.getByLabel("Name", { exact: true }).fill("HR system");
      await page.getByRole("button", { name: "Make the connection" }).click();
      await expect(page.getByRole("button", { name: "Copy the key" })).toBeVisible();
      key = ((await page.locator("code").filter({ hasText: /^klc_/ }).first().textContent()) ?? "").trim();
      expect(key, "the key is shown once").toMatch(/^klc_/);
    },
  );
  await click(
    "Back on Integrations, open Tell other systems, add HR system at its receiving address, save it, and copy its signing secret.",
    async () => {
      await page.goto("/admin/integrations");
      await page.getByRole("link", { name: "Set up tell other systems" }).click();
      await page.getByRole("link", { name: "Add a system to tell" }).first().click();
      const form = page.getByRole("dialog", { name: "Add a system to tell" });
      await form.getByLabel("Name").fill("HR system");
      await form.getByLabel("Receiving address").fill(r.url);
      await form.getByRole("button", { name: "Preview the change" }).click();
      await form.getByRole("button", { name: "Save", exact: true }).click();
      r.secret = (
        (await page
          .locator("code")
          .filter({ hasText: /^whsec_/ })
          .first()
          .textContent()) ?? ""
      ).trim();
      expect(r.secret, "the signing secret is shown once").toMatch(/^whsec_/);
    },
  );
  await click("Go on to HR system, switch on Send these events and save the change.", async () => {
    await page.getByRole("link", { name: "Go on to HR system in Tell other systems" }).click();
    await page.getByRole("switch", { name: "Send these events" }).click();
    await page.getByRole("button", { name: /^Save/ }).last().click();
    await expect(page.getByRole("switch", { name: "Send these events" })).toBeChecked();
  });
  await click(
    "The HR system exchanges its key for a token and enrols the person on the course.",
    async () => {
      const token = await page.request.post("/api/v1/token", {
        form: { grant_type: "client_credentials", client_id: key.slice(0, 12), client_secret: key },
      });
      expect(token.status(), "the key is exchanged for a token").toBe(200);
      const { access_token } = (await token.json()) as { access_token: string };
      const enrolled = await page.request.post("/api/v1/enrolments", {
        headers: { Authorization: `Bearer ${access_token}`, "Idempotency-Key": "sm126-enrol" },
        data: { email, name: "Lee Onetwentysix", courseId },
      });
      expect(enrolled.status(), "the learner is enrolled").toBe(201);
    },
  );
  const theirs = await signedIn(browser, email);
  await click("The learner signs in and reads the course to the end.", async () => {
    await theirs.goto(`/learn/${courseId}`);
    await expect(theirs.getByRole("heading", { name: "Finding the fire exits", level: 1 })).toBeVisible();
    await theirs.getByText("Finding the fire exits: what to know.").scrollIntoViewIfNeeded();
  });

  await result("The HR system receives a signed message that the person completed the course.", async () => {
    await expect
      .poll(
        () =>
          r.received.some(
            (m) => m.signed && m.body.includes('"course.completed"') && m.body.includes(courseId),
          ),
        { timeout: 60_000, message: "a signed course.completed message for the course" },
      )
      .toBe(true);
  });
  await theirs.context().close();
  await page.context().close();
});
