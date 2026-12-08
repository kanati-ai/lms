import { openCoursePage } from "./helpers";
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

const QUESTIONS = ["Report every near miss.", "Keep fire exits clear.", "Wear the kit you are given."];

test("SM5 a learner takes an exam and is shown that they passed", async ({ browser }) => {
  const email = address(5, "learner");
  const title = "SM5 Site safety";
  const bankTitle = "SM5 Site safety questions";
  const courseId = await startsWith("a learner enrolled on a course with an exam, Final exam", async () => {
    const userId = await person(email, "Finn Five");
    await sql(`delete from question_banks where title = $1`, [bankTitle]);
    const [bank] = await sql<{ id: string }>(`insert into question_banks (title) values ($1) returning id`, [
      bankTitle,
    ]);
    for (const text of QUESTIONS) {
      const content = JSON.stringify({
        format: "truefalse",
        text,
        imageKey: "",
        imageAlt: "",
        topic: "Safety",
        outcome: "",
        points: 1,
        feedbackRight: "",
        feedbackWrong: "",
        shuffle: false,
        answer: true,
      });
      const [q] = await sql<{ id: string }>(
        `insert into questions (bank_id, format, status, topic, content) values ($1, 'truefalse', 'ready', 'Safety', $2) returning id`,
        [bank?.id, content],
      );
      await sql(`insert into question_versions (question_id, version, content) values ($1, 1, $2)`, [
        q?.id,
        content,
      ]);
    }
    const id = await course(
      title,
      courseDoc(title, [
        { id: "module-one", title: "The rules", items: [coursePage("page-rules", "The three rules")] },
        {
          id: "module-exam",
          title: "Exam",
          items: [
            {
              id: "final-exam",
              kind: "exam",
              title: "Final exam",
              required: true,
              plan: [{ id: "plan-safety", bankId: bank?.id, topic: "Safety", count: QUESTIONS.length }],
              passMark: 70,
              // The exam as the how-to guide's sample has it: started with one button, with no full-screen request.
              integrity: {
                restAfter: 150,
                record: false,
                fullScreen: false,
                blockPaste: false,
                sharedWrong: true,
                fastSeconds: 5,
                jumpPoints: 40,
                leftTimes: 5,
              },
            },
          ],
        },
      ]),
    );
    await enrol(id, userId, ["page-rules"]);
    return id;
  });
  const page = await signedIn(browser, email);
  await page.goto(`/learn/${courseId}`);

  await click("Open Final exam from Contents.", async () => {
    await openCoursePage(page, "Final exam");
  });
  await click("Select Start the exam.", async () => {
    await page.getByRole("button", { name: "Start the exam" }).click();
    await expect(page.getByText(`Question 1 of ${QUESTIONS.length}`)).toBeVisible();
  });
  await click("Answer every question correctly, with Next question.", async () => {
    for (let i = 0; i < QUESTIONS.length; i++) {
      await expect(page.getByText(`Question ${i + 1} of ${QUESTIONS.length}`)).toBeVisible();
      await page.getByLabel("True", { exact: true }).check();
      if (i < QUESTIONS.length - 1) await page.getByRole("button", { name: "Next question" }).click();
    }
  });
  await click("Select Hand in.", async () => {
    await page.getByRole("button", { name: "Hand in", exact: true }).click();
    await page.getByRole("button", { name: "Hand in now" }).click();
  });

  await result("They are shown that they passed, with their score.", async () => {
    const shown = page.locator("[data-exam-result]");
    await expect(shown.getByRole("heading", { name: "You passed" })).toBeVisible();
    await expect(shown).toContainText("100%");
  });
  await page.context().close();
});
