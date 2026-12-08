import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newItem } from "~/config/course-model";
import { enrolments, examIntegrityFlags, followUps, formResponses, questionResponses } from "~/db/schema";
import {
  amendResult,
  examPools,
  grantAdjustment,
  recordEvents,
  saveAnswer,
  startExam,
  submitExam,
} from "~/server/exams.server";
import { reviewFlag } from "~/server/integrity.server";
import { followUpResults } from "~/server/learner-plan.server";
import { extraAttempt, formSummaries, learnerCourse, saveFormAnswers } from "~/server/learning.server";
import { markPracticeAnswer } from "~/server/practice.server";
import { recordResponse, saveQuestion } from "~/server/questions.server";
import { ADMIN, bank, course, enrol } from "./support/data";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite, SITE_SECRET } from "./support/site";

/** Area D, questions, checks and exams: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("d_questions");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

const page = () =>
  ({
    ...newItem("page", "Before"),
    blocks: [{ id: crypto.randomUUID(), type: "text", text: "Read." }],
  }) as never;

/** A learner on a course whose one exam draws `count` of a bank's ready questions, with these exam settings. */
async function examOn(tag: string, o: Record<string, unknown> = {}, count = 2) {
  const b = await bank(site, `D ${tag} bank`, 4);
  const exam = {
    ...newItem("exam", "Exam"),
    plan: [{ id: "plan-1", bankId: b.id, topic: "", count }],
    ...o,
  } as never as { id: string };
  const p = await site.person(`d-${tag}@rules.test`);
  const c = await course(site, { title: `D ${tag}`, items: [page(), exam] as never });
  await enrol(site, c, p.email);
  const lc = await learnerCourse(site.db, p.id, c);
  const item = lc?.doc.modules.flatMap((m) => m.items).find((i) => i.id === exam.id) as never as {
    id: string;
    navigation: string;
  };
  const key = {
    courseId: c,
    courseVersion: lc?.enrolment.courseVersion as number,
    item: item as never,
    userId: p.id,
  };
  return { p, c, b, item, key, lc };
}
async function started(tag: string, o: Record<string, unknown> = {}, count = 2) {
  const e = await examOn(tag, o, count);
  const s = await startExam(site.db, e.key);
  if (!s.ok) throw new Error(s.message);
  return { ...e, attempt: s.attempt };
}
const answer = (
  e: Awaited<ReturnType<typeof started>>,
  questionId: string,
  at = new Date(),
  moveTo?: number,
) =>
  saveAnswer(
    site.db,
    {
      attemptId: e.attempt.attemptId,
      userId: e.p.id,
      courseId: e.c,
      item: e.item as never,
      questionId,
      response: { format: "single", optionId: "right" },
      moveTo,
    },
    at,
  );

describe.skipIf(!hasDatabase)(
  "D13 an answer is marked against the exact version of the question that was shown",
  () => {
    it("D13 a question answered, then edited: the answer stays marked against the version the person saw", async () => {
      const b = await bank(site, "D13 bank", 1);
      const p = await site.person("d-d13@rules.test");
      const id = b.ids[0] as string;
      await recordResponse(site.db, {
        questionId: id,
        version: 1,
        userId: p.id,
        context: "check",
        response: { format: "single", optionId: "right" },
      });
      const [q] = await site.q<{ content: Record<string, unknown> }>(
        `select content from questions where id = $1`,
        [id],
      );
      const changed = {
        ...q?.content,
        options: [
          { id: "right", text: "Right", correct: false, feedback: "" },
          { id: "wrong", text: "Wrong", correct: true, feedback: "" },
        ],
      };
      await saveQuestion(site.db, ADMIN, b.id, id, { content: changed, status: "ready" });
      const [row] = await site.db
        .select({ version: questionResponses.version, correct: questionResponses.correct })
        .from(questionResponses)
        .where(eq(questionResponses.questionId, id));
      expect(row).toMatchObject({ version: 1, correct: true });
    });
    it("D13 an answer naming a version that does not exist: refused", async () => {
      const b = await bank(site, "D13 missing", 1);
      const p = await site.person("d-d13-missing@rules.test");
      const r = await recordResponse(site.db, {
        questionId: b.ids[0] as string,
        version: 9,
        userId: p.id,
        context: "check",
        response: { format: "single", optionId: "right" },
      });
      expect(r.ok).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D14 an answer is refused once handed in or out of time, and in a forward-only exam for a question left",
  () => {
    it("D14 an answer sent after the attempt was handed in: refused", async () => {
      const e = await started("d14-handed");
      await submitExam(site.db, {
        attemptId: e.attempt.attemptId,
        userId: e.p.id,
        courseId: e.c,
        item: e.item as never,
      });
      expect((await answer(e, e.attempt.questions[0]?.id as string)).ok).toBe(false);
    });
    it("D14 an answer sent a minute after time ran out: refused; one sent within the few seconds' grace: taken", async () => {
      const late = await started("d14-late", { timeLimitMinutes: 10 });
      const end = new Date(late.attempt.deadlineAt as string).getTime();
      expect((await answer(late, late.attempt.questions[0]?.id as string, new Date(end + 60_000))).ok).toBe(
        false,
      );
      const grace = await started("d14-grace", { timeLimitMinutes: 10 });
      const end2 = new Date(grace.attempt.deadlineAt as string).getTime();
      expect((await answer(grace, grace.attempt.questions[0]?.id as string, new Date(end2 + 5_000))).ok).toBe(
        true,
      );
    });
    it("D14 in a forward-only exam, an answer to a question already left: refused", async () => {
      const e = await started("d14-forward", { navigation: "forward" });
      const [first, second] = e.attempt.questions;
      await answer(e, first?.id as string, new Date(), 1);
      expect((await answer(e, first?.id as string)).ok).toBe(false);
      expect(second).toBeDefined();
    });
    it("D14 an answer to the current question, in time: saved", async () => {
      const e = await started("d14-saved");
      expect((await answer(e, e.attempt.questions[0]?.id as string)).ok).toBe(true);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D15 extra time, an extra attempt and a changed result are each recorded with who did it",
  () => {
    const auditOf = async (action: string) =>
      site.q<{ actor_id: string | null; details: Record<string, unknown> }>(
        `select actor_id, details from audit_events where action = $1 order by occurred_at desc`,
        [action],
      );
    it("D15 extra time granted: in the audit log with who gave it, and the reason kept encrypted, not in the log", async () => {
      const e = await examOn("d15-time");
      const admin = await site.person("d-d15-admin@rules.test", "admin");
      const r = await grantAdjustment(
        site.db,
        { id: admin.id, kind: "person" },
        {
          courseId: e.c,
          courseTitle: "D15",
          itemId: e.item.id,
          email: e.p.email,
          extraPercent: 25,
          noLimit: false,
          note: "Dyslexia support plan",
        },
        SITE_SECRET,
      );
      expect(r.ok).toBe(true);
      const [entry] = await auditOf("exam.adjustment");
      expect(entry?.actor_id).toBe(admin.id);
      expect(JSON.stringify(entry?.details)).not.toContain("Dyslexia");
      const [stored] = await site.q<{ note: string }>(
        `select note from exam_adjustments where user_id = $1`,
        [e.p.id],
      );
      expect(stored?.note).not.toContain("Dyslexia");
    });
    it("D15 a result changed with no reason given: refused", async () => {
      const e = await started("d15-noreason");
      await submitExam(site.db, {
        attemptId: e.attempt.attemptId,
        userId: e.p.id,
        courseId: e.c,
        item: e.item as never,
      });
      expect(
        (
          await amendResult(site.db, ADMIN, {
            attemptId: e.attempt.attemptId,
            passed: true,
            percent: 80,
            reason: " ",
          })
        ).ok,
      ).toBe(false);
    });
    it("D15 a result changed to a score outside 0 to 100: refused", async () => {
      const e = await started("d15-range");
      await submitExam(site.db, {
        attemptId: e.attempt.attemptId,
        userId: e.p.id,
        courseId: e.c,
        item: e.item as never,
      });
      expect(
        (
          await amendResult(site.db, ADMIN, {
            attemptId: e.attempt.attemptId,
            passed: true,
            percent: 120,
            reason: "Marked wrongly",
          })
        ).ok,
      ).toBe(false);
    });
    it("D15 a result changed with a reason: the values before and after are kept, and it is in the audit log", async () => {
      const e = await started("d15-amend");
      await submitExam(site.db, {
        attemptId: e.attempt.attemptId,
        userId: e.p.id,
        courseId: e.c,
        item: e.item as never,
      });
      const admin = await site.person("d-d15-amender@rules.test", "admin");
      expect(
        (
          await amendResult(
            site.db,
            { id: admin.id, kind: "person" },
            {
              attemptId: e.attempt.attemptId,
              passed: true,
              percent: 90,
              reason: "Question 2 was marked wrongly",
            },
          )
        ).ok,
      ).toBe(true);
      const [entry] = await auditOf("exam.result-change");
      expect(entry?.actor_id).toBe(admin.id);
      expect(JSON.stringify(entry?.details)).toMatch(/before/);
      expect(JSON.stringify(entry?.details)).toMatch(/after/);
    });
    it("D15 an extra attempt given: in the audit log with who gave it", async () => {
      const e = await examOn("d15-extra");
      const admin = await site.person("d-d15-giver@rules.test", "admin");
      expect(
        (
          await extraAttempt(
            site.db,
            { id: admin.id, kind: "person" },
            e.c,
            e.lc?.enrolment.id as string,
            e.item.id,
            "Fire alarm",
            SITE_SECRET,
          )
        ).ok,
      ).toBe(true);
      expect((await auditOf("exam.extra-attempt"))[0]?.actor_id).toBe(admin.id);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D17 a question that has been answered keeps that version; editing it makes a new one",
  () => {
    const edit = async (bankId: string, id: string) => {
      const [q] = await site.q<{ content: Record<string, unknown> }>(
        `select content from questions where id = $1`,
        [id],
      );
      return saveQuestion(site.db, ADMIN, bankId, id, {
        content: { ...q?.content, text: "Edited wording?" },
        status: "ready",
      });
    };
    it("D17 a question nobody has answered, edited: it stays the same version", async () => {
      const b = await bank(site, "D17 fresh", 1);
      const r = await edit(b.id, b.ids[0] as string);
      expect(r).toMatchObject({ ok: true, version: 1, newVersion: false });
    });
    it("D17 a question someone has answered, edited: a new version is made and the old one is kept as it was", async () => {
      const b = await bank(site, "D17 answered", 1);
      const id = b.ids[0] as string;
      const p = await site.person("d-d17@rules.test");
      await recordResponse(site.db, {
        questionId: id,
        version: 1,
        userId: p.id,
        context: "check",
        response: { format: "single", optionId: "right" },
      });
      const r = await edit(b.id, id);
      expect(r).toMatchObject({ ok: true, version: 2, newVersion: true });
      const [old] = await site.q<{ content: { text: string } }>(
        `select content from question_versions where question_id = $1 and version = 1`,
        [id],
      );
      expect(old?.content.text).not.toBe("Edited wording?");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D18 a question shown more than the exam's set number of times is rested and no longer drawn",
  () => {
    async function shown(times: number, restAfter: number | null) {
      const b = await bank(site, `D18 ${times} ${restAfter}`, 2);
      await site.q(`insert into question_exposure (question_id, shown) values ($1, $2)`, [b.ids[0], times]);
      const item = {
        plan: [{ id: "row", bankId: b.id, topic: "", count: 2 }],
        integrity: { ...(newItem("exam", "E") as { integrity: object }).integrity, restAfter },
      } as never;
      const pools = await examPools(site.db, item, { rest: true });
      return { ids: (pools.row ?? []).map((q) => q.id), first: b.ids[0] as string };
    }
    it("D18 a question shown as many times as the exam's limit: no longer drawn", async () => {
      const r = await shown(10, 10);
      expect(r.ids).not.toContain(r.first);
    });
    it("D18 a question shown one time fewer: still drawn", async () => {
      const r = await shown(9, 10);
      expect(r.ids).toContain(r.first);
    });
    it("D18 an exam with resting switched off: the question is drawn however often it has been shown", async () => {
      const r = await shown(1000, null);
      expect(r.ids).toContain(r.first);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D19 a flag, or its review, never changes a result; the most a review gives is a free retake",
  () => {
    async function flagged(tag: string) {
      const e = await started(tag);
      await submitExam(site.db, {
        attemptId: e.attempt.attemptId,
        userId: e.p.id,
        courseId: e.c,
        item: e.item as never,
      });
      await site.db.insert(examIntegrityFlags).values({
        attemptId: e.attempt.attemptId,
        courseId: e.c,
        itemId: e.item.id,
        userId: e.p.id,
        reasons: [] as never,
      } as never);
      const before = (
        await site.q<{ passed: boolean; percent: number }>(
          `select passed, percent from exam_attempts where id = $1`,
          [e.attempt.attemptId],
        )
      )[0];
      return { e, before };
    }
    it("D19 a flag reviewed with no action: the result is as it was", async () => {
      const { e, before } = await flagged("d19-none");
      await reviewFlag(site.db, ADMIN, e.attempt.attemptId, "no-action", "", SITE_SECRET);
      expect(
        (await site.q(`select passed, percent from exam_attempts where id = $1`, [e.attempt.attemptId]))[0],
      ).toEqual(before);
    });
    it("D19 a flag reviewed with a free retake: one more attempt is offered, and the result is as it was", async () => {
      const { e, before } = await flagged("d19-retake");
      await reviewFlag(site.db, ADMIN, e.attempt.attemptId, "retake", "", SITE_SECRET);
      expect(
        (await site.q(`select passed, percent from exam_attempts where id = $1`, [e.attempt.attemptId]))[0],
      ).toEqual(before);
      const [adj] = await site.q<{ extra_attempts: number }>(
        `select extra_attempts from exam_adjustments where user_id = $1`,
        [e.p.id],
      );
      expect(adj?.extra_attempts).toBe(1);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D20 an exam page records events only against the person's own attempt, while open or just handed in",
  () => {
    const stored = async (attemptId: string) =>
      Number(
        (
          await site.q<{ n: number }>(
            `select count(*)::int as n from exam_attempt_events where attempt_id = $1`,
            [attemptId],
          )
        )[0]?.n ?? 0,
      );
    const events = (n = 1) =>
      Array.from({ length: n }, () => ({ kind: "left-page", at: new Date().toISOString() }));
    it("D20 events reported for the person's own open attempt: stored", async () => {
      const e = await started("d20-own");
      await recordEvents(site.db, {
        attemptId: e.attempt.attemptId,
        userId: e.p.id,
        courseId: e.c,
        item: e.item as never,
        events: events(2),
      });
      expect(await stored(e.attempt.attemptId)).toBeGreaterThanOrEqual(2);
    });
    it("D20 events reported for someone else's attempt: not stored", async () => {
      const e = await started("d20-theirs");
      const before = await stored(e.attempt.attemptId);
      const other = await site.person("d-d20-other@rules.test");
      await recordEvents(site.db, {
        attemptId: e.attempt.attemptId,
        userId: other.id,
        courseId: e.c,
        item: e.item as never,
        events: events(2),
      });
      expect(await stored(e.attempt.attemptId)).toBe(before);
    });
    it("D20 events reported long after the attempt was handed in: not stored", async () => {
      const e = await started("d20-late");
      await submitExam(site.db, {
        attemptId: e.attempt.attemptId,
        userId: e.p.id,
        courseId: e.c,
        item: e.item as never,
      });
      const before = await stored(e.attempt.attemptId);
      await recordEvents(
        site.db,
        {
          attemptId: e.attempt.attemptId,
          userId: e.p.id,
          courseId: e.c,
          item: e.item as never,
          events: events(2),
        },
        new Date(Date.now() + 10 * 60_000),
      );
      expect(await stored(e.attempt.attemptId)).toBe(before);
    });
    it("D20 events past the most one attempt may hold: not stored", async () => {
      const e = await started("d20-full");
      for (let i = 0; i < 11; i++)
        await recordEvents(site.db, {
          attemptId: e.attempt.attemptId,
          userId: e.p.id,
          courseId: e.c,
          item: e.item as never,
          events: events(200),
        });
      expect(await stored(e.attempt.attemptId)).toBe(2_000);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D21 a practice answer is marked against the version shown, never counts, and is not kept when viewing as",
  () => {
    async function check(tag: string) {
      const b = await bank(site, `D21 ${tag}`, 2);
      const item = { ...newItem("check", "Practice"), mode: "chosen", questionIds: b.ids } as never;
      const p = await site.person(`d-${tag}@rules.test`);
      return { b, item, p };
    }
    const kept = async (userId: string) =>
      Number(
        (
          await site.q<{ n: number }>(
            `select count(*)::int as n from question_responses where user_id = $1`,
            [userId],
          )
        )[0]?.n ?? 0,
      );
    it("D21 a learner's practice answer: marked against the version shown, kept, and it changes nothing about finishing", async () => {
      const { b, item, p } = await check("d21-kept");
      const r = await markPracticeAnswer(
        site.db,
        item,
        {
          questionId: b.ids[0] as string,
          version: 1,
          response: { format: "single", optionId: "right" },
          attempt: 1,
        },
        { userId: p.id, courseId: crypto.randomUUID() },
      );
      expect(r?.correct).toBe(true);
      expect(await kept(p.id)).toBe(1);
      expect(
        await site.q(
          `select 1 from item_progress ip join enrolments e on e.id = ip.enrolment_id where e.user_id = $1`,
          [p.id],
        ),
      ).toHaveLength(0);
    });
    it("D21 the same by someone viewing as the learner, or on the visitor demo: marked and not kept", async () => {
      const { b, item, p } = await check("d21-viewing");
      const r = await markPracticeAnswer(
        site.db,
        item,
        {
          questionId: b.ids[0] as string,
          version: 1,
          response: { format: "single", optionId: "right" },
          attempt: 1,
        },
        null,
      );
      expect(r?.correct).toBe(true);
      expect(await kept(p.id)).toBe(0);
    });
    it("D21 an answer to a question that is not part of the check: refused", async () => {
      const { item, p } = await check("d21-other");
      const elsewhere = await bank(site, "D21 elsewhere", 1);
      const r = await markPracticeAnswer(
        site.db,
        item,
        {
          questionId: elsewhere.ids[0] as string,
          version: 1,
          response: { format: "single", optionId: "right" },
          attempt: 1,
        },
        { userId: p.id, courseId: crypto.randomUUID() },
      );
      expect(r).toBeNull();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "D22 a feedback form's answers must each be one of its own, every question answered; builders see them counted",
  () => {
    const form = () =>
      ({
        ...newItem("form", "Feedback"),
        questions: [
          { id: "q-useful", text: "Was it useful?", choices: ["Yes", "No"] },
          { id: "q-length", text: "Was it the right length?", choices: ["Too long", "About right"] },
        ],
        comment: true,
      }) as never as { id: string };
    async function onForm(tag: string) {
      const f = form();
      const p = await site.person(`d-${tag}@rules.test`);
      const c = await course(site, { title: `D22 ${tag}`, items: [f] as never });
      await enrol(site, c, p.email);
      const send = (answers: Record<string, string>, comment = "") =>
        saveFormAnswers(site.db, p.id, c, f.id, JSON.stringify({ answers, comment }), {
          siteName: site.services.siteName,
        });
      return { p, c, f, send };
    }
    it("D22 answers each one of their question's own, every question answered: saved, and the form is done", async () => {
      const { send } = await onForm("d22-ok");
      expect((await send({ "q-useful": "Yes", "q-length": "About right" })).ok).toBe(true);
    });
    it("D22 an answer that is not one of the question's own: refused", async () => {
      const { send } = await onForm("d22-other");
      expect((await send({ "q-useful": "Maybe", "q-length": "About right" })).ok).toBe(false);
    });
    it("D22 a question left out, or a comment over 1,000 characters: refused", async () => {
      const { send } = await onForm("d22-missing");
      expect((await send({ "q-useful": "Yes" })).ok).toBe(false);
      expect((await send({ "q-useful": "Yes", "q-length": "About right" }, "x".repeat(1_001))).ok).toBe(
        false,
      );
    });
    it("D22 the form sent again: the new answers replace the old", async () => {
      const { p, f, send } = await onForm("d22-again");
      await send({ "q-useful": "Yes", "q-length": "About right" });
      await send({ "q-useful": "No", "q-length": "Too long" });
      const rows = await site.db
        .select({ answers: formResponses.answers })
        .from(formResponses)
        .innerJoin(enrolments, eq(enrolments.id, formResponses.enrolmentId))
        .where(and(eq(enrolments.userId, p.id), eq(formResponses.itemId, f.id)));
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows[0]?.answers)).toContain('"q-useful":"No"');
    });
    it("D22 what builders see: how many chose each answer and the comments, with no names; follow-up results: totals and a count of people", async () => {
      const { c, f, send } = await onForm("d22-summary");
      await send({ "q-useful": "Yes", "q-length": "About right" }, "Clear and short.");
      const doc = (
        await learnerCourse(
          site.db,
          (
            await site.q<{ user_id: string }>(`select user_id from enrolments where course_id = $1`, [c])
          )[0]?.user_id as string,
          c,
        )
      )?.doc;
      const summary = await formSummaries(site.db, c, doc as never);
      expect(summary[f.id]?.counts["q-useful"]?.Yes).toBe(1);
      expect(summary[f.id]?.comments).toEqual(["Clear and short."]);
      expect(JSON.stringify(summary)).not.toMatch(/@rules\.test|d-d22/);
      const [e] = await site.q<{ id: string }>(`select id from enrolments where course_id = $1`, [c]);
      await site.db.insert(followUps).values({
        enrolmentId: e?.id as string,
        day: 7,
        questions: [] as never,
        results: { byOutcome: { "0": { right: 1, total: 2 } }, answers: [] } as never,
        answeredAt: new Date(),
      } as never);
      const results = await followUpResults(site.db, c);
      expect(results[0]).toMatchObject({ outcome: 0, day: 7, right: 1, total: 2, people: 1 });
      expect(JSON.stringify(results)).not.toMatch(/@rules\.test/);
    });
  },
);
