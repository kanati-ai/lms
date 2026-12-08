import {
  address,
  click,
  course,
  courseDoc,
  coursePage,
  downloaded,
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

test("SM7 a learner downloads a certificate and their record", async ({ browser }) => {
  const email = address(7, "learner");
  const title = "SM7 Data protection basics";
  await startsWith("a learner with one completed course", async () => {
    const userId = await person(email, "Sal Seven");
    const id = await course(
      title,
      courseDoc(
        title,
        [{ id: "module-one", title: "The basics", items: [coursePage("page-data", "Personal data")] }],
        {
          certificate: true,
        },
      ),
    );
    const [enrolment] = await sql<{ id: string }>(
      `insert into enrolments (course_id, user_id, course_version, source, status, started_at, completed_at)
       values ($1, $2, 1, 'admin', 'completed', now() - interval '2 days', now() - interval '1 day') returning id`,
      [id, userId],
    );
    await sql(`insert into item_progress (enrolment_id, item_id, done_at) values ($1, 'page-data', now())`, [
      enrolment?.id,
    ]);
    await sql(`delete from certificates where number = 'SM7-0001'`);
    await sql(
      `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title,
         completed_at, issued_at)
       values ('SM7-0001', $1, $2, $3, 1, 'Sal Seven', $4, now() - interval '1 day', now() - interval '1 day')`,
      [enrolment?.id, userId, id, title],
    );
  });
  const page = await signedIn(browser, email);
  let certificate = "";
  let record = "";

  await click("Select Record in the menu.", async () => {
    await page.getByRole("link", { name: "Record", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Record", level: 1 })).toBeVisible();
  });
  await click("Select Certificate beside the course.", async () => {
    certificate = await downloaded(page, () =>
      page.getByRole("link", { name: `Certificate for ${title} (PDF)` }).click(),
    );
  });
  await click("Select Download PDF.", async () => {
    record = await downloaded(page, () => page.getByRole("link", { name: "Download PDF" }).click());
  });

  await result("The certificate and the record both download.", async () => {
    expect(certificate, "the certificate is a PDF file").toBe("%PDF-");
    expect(record, "the record is a PDF file").toBe("%PDF-");
  });
  await page.context().close();
});
