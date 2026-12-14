import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { unzipSync } from "fflate";
import { storageDir } from "../playwright.config";
import { scormZip } from "../tests/fixtures/scorm-packages";
import {
  address,
  click,
  course,
  courseDoc,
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

test("SM8 a learner runs an imported SCORM 1.2 course and it is recorded as complete", async ({
  browser,
}) => {
  const email = address(8, "learner");
  const title = "SM8 Ladder safety";
  const courseId = await startsWith(
    "a learner enrolled on a course that is one imported SCORM 1.2 package",
    async () => {
      const userId = await person(email, "Eve Eight");
      // The package, stored as an upload stores it.
      const files = unzipSync(scormZip("scorm12"));
      await sql(`delete from scorm_packages where file_name = 'sm8-ladder.zip'`);
      const [pkg] = await sql<{ id: string }>(
        `insert into scorm_packages (state, version, title, launch, file_name, info, files, file_count, total_bytes)
         values ('ready', '1.2', 'Ladder safety', 'content/index.html', 'sm8-ladder.zip', $1, '[]', $2, 0) returning id`,
        [
          JSON.stringify({
            version: "1.2",
            title: "Ladder safety",
            launch: "content/index.html",
            masteryScore: 70,
            launchData: "launch-data-12",
            completionThreshold: null,
            maxTimeAllowed: "",
            timeLimitAction: "",
          }),
          Object.keys(files).length,
        ],
      );
      for (const [path, bytes] of Object.entries(files)) {
        const target = `${storageDir}/scorm/${pkg?.id}/${path}`;
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes);
      }
      const id = await course(
        title,
        courseDoc(title, [
          {
            id: "module-one",
            title: "Course",
            items: [
              {
                id: "scorm-item",
                kind: "scorm",
                title: "Ladder package",
                required: true,
                packageId: pkg?.id,
                packageName: "sm8-ladder.zip",
                packageTitle: "Ladder safety",
                packageVersion: "1.2",
                packageRev: 1,
                doneWhen: "either",
                passMark: null,
                attempts: null,
                scoreCounts: "best",
              },
            ],
          },
        ]),
      );
      await enrol(id, userId);
      return id;
    },
  );
  const page = await signedIn(browser, email);
  /** The package's own page, inside the frame on the content address. */
  const pkg = page
    .frameLocator("iframe[title='Ladder safety']")
    .frameLocator("iframe[title='Course package']");

  await click("Open the course from Home. The package runs inside the page.", async () => {
    await page.locator(`[data-carry-on] a[href="/learn/${courseId}"]`).first().click();
    await expect(pkg.getByRole("button", { name: "Finish with 80%" })).toBeVisible();
  });
  await click("Go through the package to its end.", async () => {
    await pkg.getByRole("button", { name: "Go to page 3" }).click();
    await pkg.getByRole("button", { name: "Finish with 80%" }).click();
    // A person sees the attempt is finished before leaving; the package's last save is sent by then.
    await expect(page.getByRole("status").filter({ hasText: "This attempt is finished." })).toBeVisible();
  });

  await result("The course is recorded as complete.", async () => {
    // The package's last save reaches the site a moment after it says it has finished.
    await expect(async () => {
      await page.goto("/record");
      const row = page
        .getByRole("list", { name: "Completed courses" })
        .getByRole("listitem")
        .filter({ hasText: title });
      await expect(row).toContainText("Completed", { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  });
  await page.context().close();
});
