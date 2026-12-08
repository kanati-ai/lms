import {
  address,
  click,
  course,
  courseDoc,
  coursePage,
  expect,
  person,
  result,
  shown,
  signedIn,
  sql,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

test("SM114 a learner is refused the administrator's pages and another learner's certificate", async ({
  browser,
}) => {
  const email = address(114, "learner");
  const other = address(114, "other");
  const title = "SM114 Site induction";
  const certificate = await startsWith("a learner, signed in", async () => {
    await person(email, "Lyn Onefourteen");
    // Someone else, with a certificate of their own.
    const otherId = await person(other, "Otto Onefourteen");
    const id = await course(
      title,
      courseDoc(
        title,
        [{ id: "module-one", title: "Welcome", items: [coursePage("page-site", "Around the site")] }],
        {
          certificate: true,
        },
      ),
    );
    const [enrolment] = await sql<{ id: string }>(
      `insert into enrolments (course_id, user_id, course_version, source, status, started_at, completed_at)
       values ($1, $2, 1, 'admin', 'completed', now() - interval '2 days', now() - interval '1 day') returning id`,
      [id, otherId],
    );
    await sql(`delete from certificates where number = 'SM114-0001'`);
    const [cert] = await sql<{ id: string }>(
      `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title,
         completed_at, issued_at)
       values ('SM114-0001', $1, $2, $3, 1, 'Otto Onefourteen', $4, now() - interval '1 day', now() - interval '1 day')
       returning id`,
      [enrolment?.id, otherId, id, title],
    );
    return cert?.id as string;
  });
  const page = await signedIn(browser, email);
  /** What came back for an address typed into the browser: its status, or "a file" if a download began. */
  const typed = async (path: string) =>
    page
      .goto(path)
      .then((r) => String(r?.status()))
      .catch((e: Error) => (/download/i.test(e.message) ? "a file" : Promise.reject(e)));
  const seen: Record<string, string> = {};
  const words: Record<string, string> = {};

  await click("Type the address of the administrator's People page.", async () => {
    seen.people = await typed("/admin/people");
    words.people = await shown(page);
  });
  await click("Type the address of another learner's certificate.", async () => {
    seen.certificate = await typed(`/certificates/${certificate}`);
    words.certificate = await shown(page);
  });

  await result("Both are refused, and nothing about anyone else is shown.", async () => {
    expect(seen.people, "the People page's answer").toBe("403");
    expect(seen.certificate, "the certificate's answer").toBe("404");
    for (const text of [words.people, words.certificate]) {
      expect(text).not.toContain("Otto Onefourteen");
      expect(text).not.toContain(other);
    }
  });
  await page.context().close();
});
