import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newItem } from "~/config/course-model";
import { recordTime } from "~/server/activity.server";
import { saveEvidence } from "~/server/evidence.server";
import { keepDraft as keepPlanDraft, markNeedsCheck, savePlan } from "~/server/learner-plan.server";
import {
  learnerCourse,
  leaveCourse,
  markDone,
  rejoinCourse,
  TAKEN_BACK,
  takeBackCompletion,
} from "~/server/learning.server";
import { bookSession, markAttendance } from "~/server/live-sessions.server";
import { resetProgress } from "~/server/person.server";
import { itemResult } from "~/server/scorm.server";
import { bank, course, enrol } from "./support/data";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite } from "./support/site";

/** Area C, progress and finishing a course: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("c_progress");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

const opts = () => ({ siteName: site.services.siteName });
const page = (title: string) =>
  ({
    ...newItem("page", title),
    blocks: [{ id: crypto.randomUUID(), type: "text", text: "Words." }],
  }) as never;
async function learnerOn(
  tag: string,
  items: unknown[],
  rules: Record<string, unknown> = {},
  access: Record<string, unknown> = {},
) {
  const p = await site.person(`c-${tag}@rules.test`);
  const c = await course(site, {
    title: `C ${tag}`,
    items: items as never,
    rules: rules as never,
    access: access as never,
  });
  await enrol(site, c, p.email);
  const [e] = await site.q<{ id: string }>(
    `select id from enrolments where user_id = $1 and course_id = $2`,
    [p.id, c],
  );
  return { p, c, enrolmentId: e?.id as string };
}
const doneRows = async (enrolmentId: string) =>
  site.q<{ item_id: string }>(`select item_id from item_progress where enrolment_id = $1`, [enrolmentId]);

describe.skipIf(!hasDatabase)(
  "C12 a learner marks done only an item they record themselves, when it is open to them",
  () => {
    it("C12 a page that is open to the learner: marked done", async () => {
      const a = page("A");
      const { p, c } = await learnerOn("c12-open", [a]);
      expect((await markDone(site.db, p.id, c, (a as { id: string }).id, opts())).ok).toBe(true);
    });
    it("C12 an exam: cannot be marked done this way", async () => {
      const b = await bank(site, "C12 bank", 2);
      const exam = {
        ...newItem("exam", "Exam"),
        plan: [{ id: "plan-1", bankId: b.id, topic: "", count: 1 }],
      };
      const { p, c } = await learnerOn("c12-exam", [page("A"), exam]);
      expect((await markDone(site.db, p.id, c, exam.id, opts())).ok).toBe(false);
    });
    it("C12 a page not open yet: refused, saying why", async () => {
      const a = page("A");
      const b = page("B") as { id: string };
      const { p, c } = await learnerOn("c12-locked", [a, b], { order: "sequence" });
      const r = await markDone(site.db, p.id, c, b.id, opts());
      expect(r.ok).toBe(false);
      expect(r.message.length).toBeGreaterThan(0);
    });
    it("C12 a course they are not on: refused", async () => {
      const a = page("A") as { id: string };
      const { c } = await learnerOn("c12-owner", [a]);
      const stranger = await site.person("c-c12-stranger@rules.test");
      expect((await markDone(site.db, stranger.id, c, a.id, opts())).ok).toBe(false);
    });
    it("C12 the same page marked twice: recorded once", async () => {
      const a = page("A") as { id: string };
      const b = page("B");
      const { p, c, enrolmentId } = await learnerOn("c12-twice", [a, b]);
      await markDone(site.db, p.id, c, a.id, opts());
      await markDone(site.db, p.id, c, a.id, opts());
      expect((await doneRows(enrolmentId)).filter((r) => r.item_id === a.id)).toHaveLength(1);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "C14 finishing is taken back when the attendance that completed the course is reversed",
  () => {
    const starts = new Date(Date.now() + 2 * 86_400_000);
    const liveItem = () =>
      ({
        ...newItem("live", "Session"),
        required: true,
        startsAt: starts.toISOString().slice(0, 16),
        minutes: 60,
        capacity: 10,
        place: "Room 1",
      }) as never;
    async function attended(tag: string, extra: unknown[] = []) {
      const live = liveItem() as { id: string };
      const { p, c, enrolmentId } = await learnerOn(tag, [live, ...extra], { completion: "required" });
      await bookSession(site.db, p.id, c, live.id);
      const later = new Date(starts.getTime() + 3_600_000);
      const admin = {
        id: (await site.person(`c-${tag}-admin@rules.test`, "admin")).id,
        kind: "person" as const,
      };
      await markAttendance(site.db, admin, c, live.id, { [enrolmentId]: "yes" }, { ...opts(), now: later });
      return { p, c, enrolmentId, live, admin, later };
    }
    it("C14 a course finished by attending a session, then marked Did not attend: under way again, certificate withdrawn, recorded", async () => {
      const { p, c, enrolmentId, live, admin, later } = await attended("c14-reverse");
      expect(
        (await site.q<{ status: string }>(`select status from enrolments where id = $1`, [enrolmentId]))[0]
          ?.status,
      ).toBe("completed");
      await markAttendance(site.db, admin, c, live.id, { [enrolmentId]: "no" }, { ...opts(), now: later });
      expect(
        (await site.q<{ status: string }>(`select status from enrolments where id = $1`, [enrolmentId]))[0]
          ?.status,
      ).toBe("active");
      const certs = await site.q<{ withdrawn_at: Date | null; withdrawn_reason: string | null }>(
        `select * from certificates where user_id = $1 and course_id = $2`,
        [p.id, c],
      );
      expect(certs.every((x) => x.withdrawn_at !== null)).toBe(true);
      expect(
        (await site.q(`select 1 from audit_events where action = $1`, [TAKEN_BACK])).length,
      ).toBeGreaterThan(0);
    });
    it("C14 the same change where the course is still finished by its rules: nothing happens", async () => {
      const { p, c, live, admin } = await attended("c14-still");
      await site.q(
        `update enrolments set status = 'completed', completed_at = now() where user_id = $1 and course_id = $2`,
        [p.id, c],
      );
      // The learner's record still holds the session as done in a way the change does not undo.
      const [e] = await site.q<{ id: string }>(
        `select id from enrolments where user_id = $1 and course_id = $2`,
        [p.id, c],
      );
      await site.q(
        `insert into item_progress (enrolment_id, item_id, done_at) values ($1, $2, now()) on conflict do nothing`,
        [e?.id, live.id],
      );
      expect(
        await takeBackCompletion(site.db, admin as never, p.id, c, { kind: "attendance", itemId: live.id }),
      ).toBeNull();
    });
    it("C14 a course that was never finished: nothing happens", async () => {
      const live = liveItem() as { id: string };
      const { p, c } = await learnerOn("c14-never", [live]);
      const admin = {
        id: (await site.person("c-c14-never-admin@rules.test", "admin")).id,
        kind: "person" as const,
      };
      expect(
        await takeBackCompletion(site.db, admin, p.id, c, { kind: "attendance", itemId: live.id }),
      ).toBeNull();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "C16 resetting a person's progress keeps their earlier work on record but it no longer counts",
  () => {
    it("C16 after a reset: nothing counts as done on the course", async () => {
      const a = page("A") as { id: string };
      const { p, c, enrolmentId } = await learnerOn("c16-reset", [a, page("B")]);
      await markDone(site.db, p.id, c, a.id, opts());
      expect((await resetProgress(site.db, { id: null, kind: "system" }, p.id, enrolmentId)).ok).toBe(true);
      const lc = await learnerCourse(site.db, p.id, c);
      expect(Object.keys(lc?.done ?? {})).toEqual([]);
    });
    it("C16 the earlier work is still on record, and the reset is in the audit log", async () => {
      const a = page("A") as { id: string };
      const { p, c, enrolmentId } = await learnerOn("c16-record", [a, page("B")]);
      await markDone(site.db, p.id, c, a.id, opts());
      await resetProgress(site.db, { id: null, kind: "system" }, p.id, enrolmentId);
      // The reset's own entry in the audit log keeps what was done before it, item by item.
      const [entry] = await site.q<{
        details: { userId: string; before: { itemsDone: { itemId: string }[] } };
      }>(`select details from audit_events where action = 'person.reset' and details->>'userId' = $1`, [
        p.id,
      ]);
      expect(entry?.details.before.itemsDone.map((x) => x.itemId)).toContain(a.id);
    });
    it("C16 a reset asked for with another person's enrolment: not found", async () => {
      const { enrolmentId } = await learnerOn("c16-theirs", [page("A")]);
      const other = await site.person("c-c16-other@rules.test");
      expect((await resetProgress(site.db, { id: null, kind: "system" }, other.id, enrolmentId)).ok).toBe(
        false,
      );
    });
  },
);

describe.skipIf(!hasDatabase)("C17 learning time adds at most a minute for each report from a page", () => {
  const total = async (userId: string, courseId: string) =>
    Number(
      (
        await site.q<{ s: number }>(
          `select coalesce(sum(seconds), 0)::int as s from learning_time where user_id = $1 and course_id = $2`,
          [userId, courseId],
        )
      )[0]?.s ?? 0,
    );
  it("C17 a page reports 30 seconds: 30 are added", async () => {
    const { p, c } = await learnerOn("c17-thirty", [page("A")]);
    await recordTime(site.db, p.id, c, 30);
    expect(await total(p.id, c)).toBe(30);
  });
  it("C17 a page reports 500 seconds: 60 are added", async () => {
    const { p, c } = await learnerOn("c17-lots", [page("A")]);
    await recordTime(site.db, p.id, c, 500);
    expect(await total(p.id, c)).toBe(60);
  });
  it("C17 a page reports nothing, or less than nothing: nothing is added", async () => {
    const { p, c } = await learnerOn("c17-none", [page("A")]);
    await recordTime(site.db, p.id, c, 0);
    await recordTime(site.db, p.id, c, -40);
    expect(await total(p.id, c)).toBe(0);
  });
});

describe.skipIf(!hasDatabase)(
  "C18 a learner leaves a course only where it allows it, and an undo straight away puts them back",
  () => {
    const enrolment = async (userId: string, courseId: string) =>
      (
        await site.q<{ status: string; course_version: number; due_at: Date | null }>(
          `select status, course_version, due_at from enrolments where user_id = $1 and course_id = $2`,
          [userId, courseId],
        )
      )[0];
    it("C18 a course that allows leaving: the learner is off it, and their record is kept", async () => {
      const a = page("A") as { id: string };
      const { p, c, enrolmentId } = await learnerOn("c18-leave", [a, page("B")], {}, { canLeave: true });
      await markDone(site.db, p.id, c, a.id, opts());
      expect((await leaveCourse(site.db, p.id, c)).ok).toBe(true);
      expect((await enrolment(p.id, c))?.status).toBe("left");
      expect((await doneRows(enrolmentId)).length).toBe(1);
    });
    it("C18 a course that does not: refused", async () => {
      const { p, c } = await learnerOn("c18-stay", [page("A")], {}, { canLeave: false });
      expect((await leaveCourse(site.db, p.id, c)).ok).toBe(false);
    });
    it("C18 undo straight after leaving: the same place on the course, with its progress, version and due date", async () => {
      const a = page("A") as { id: string };
      const { p, c, enrolmentId } = await learnerOn(
        "c18-undo",
        [a, page("B")],
        { dueKind: "days", dueDays: 14 },
        { canLeave: true },
      );
      await markDone(site.db, p.id, c, a.id, opts());
      const before = await enrolment(p.id, c);
      await leaveCourse(site.db, p.id, c);
      expect((await rejoinCourse(site.db, p.id, c)).ok).toBe(true);
      const after = await enrolment(p.id, c);
      expect(after?.status).toBe("active");
      expect(after?.course_version).toBe(before?.course_version);
      expect(after?.due_at?.toISOString()).toBe(before?.due_at?.toISOString());
      expect((await doneRows(enrolmentId)).length).toBe(1);
    });
    it("C18 undo after its time has passed: refused", async () => {
      const { p, c } = await learnerOn("c18-late", [page("A")], {}, { canLeave: true });
      await leaveCourse(site.db, p.id, c);
      expect((await rejoinCourse(site.db, p.id, c, new Date(Date.now() + 24 * 3_600_000))).ok).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "C19 saving a plan counts as done only lessons of modules the server's own marking showed the learner knows",
  () => {
    /** A course of two modules, each a page and a knowledge check of its own questions; a third module holds an exam. */
    async function planned(tag: string) {
      const b1 = await bank(site, `C19 ${tag} one`, 3);
      const b2 = await bank(site, `C19 ${tag} two`, 3);
      const check = (ids: string[]) => ({ ...newItem("check", "Check"), mode: "chosen", questionIds: ids });
      const p1 = page("Lesson one") as { id: string };
      const p2 = page("Lesson two") as { id: string };
      const exam = {
        ...newItem("exam", "Exam"),
        plan: [{ id: "plan-1", bankId: b1.id, topic: "", count: 1 }],
      };
      const who = await site.person(`c-${tag}@rules.test`);
      // The first module is lessons and a check; the second also holds an exam.
      const c = await course(site, {
        title: `C19 ${tag}`,
        modules: [
          [p1, check(b1.ids)],
          [p2, exam, check(b2.ids)],
        ] as never,
      });
      await enrol(site, c, who.email);
      const lc = await learnerCourse(site.db, who.id, c);
      return { who, c, lc: lc as NonNullable<typeof lc>, p1, exam, b1, b2 };
    }
    const answers = (moduleId: string, ids: string[], right: boolean) => {
      const f = new FormData();
      for (const id of ids) {
        f.append("q", `${moduleId}:${id}:1`);
        f.append(`a:${id}`, right ? "right" : "wrong");
      }
      return f;
    };
    it("C19 a module the server's marking showed the learner knows: its lessons are counted as done by the needs check", async () => {
      const { who, c, lc, p1, b1 } = await planned("c19-known");
      const m = lc.doc.modules[0]?.id as string;
      const marked = await markNeedsCheck(site.db, lc.doc, answers(m, b1.ids, true));
      expect(marked.known).toContain(m);
      await keepPlanDraft(site.db, lc.enrolment, { role: "", know: "some", known: marked.known });
      expect((await savePlan(site.db, who.id, c, { role: "", know: "some", when: "none" }, opts())).ok).toBe(
        true,
      );
      const rows = await site.q<{ item_id: string; via: string }>(
        `select item_id, via from item_progress where enrolment_id = $1`,
        [lc.enrolment.id],
      );
      expect(rows.find((r) => r.item_id === p1.id)?.via).toBe("needs-check");
    });
    it("C19 a module the page claims they know, which the marking did not show: ignored", async () => {
      const { lc, b1 } = await planned("c19-claimed");
      const m = lc.doc.modules[0]?.id as string;
      const marked = await markNeedsCheck(site.db, lc.doc, answers(m, b1.ids, false));
      expect(marked.known).not.toContain(m);
    });
    it("C19 an exam or a course package in a known module: not counted as done", async () => {
      const { who, c, lc, exam, b2 } = await planned("c19-exam");
      // The module holding the exam, answered all right, and even claimed as known: its exam is never counted.
      const m = lc.doc.modules[1]?.id as string;
      const marked = await markNeedsCheck(site.db, lc.doc, answers(m, b2.ids, true));
      expect(marked.known).not.toContain(m);
      await keepPlanDraft(site.db, lc.enrolment, { role: "", know: "some", known: [...marked.known, m] });
      await savePlan(site.db, who.id, c, { role: "", know: "some", when: "none" }, opts());
      const rows = await site.q<{ item_id: string }>(
        `select item_id from item_progress where enrolment_id = $1`,
        [lc.enrolment.id],
      );
      expect(rows.map((r) => r.item_id)).not.toContain(exam.id);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "C21 whether a package is done, and which score counts, follow the item's settings",
  () => {
    const key = { courseId: crypto.randomUUID(), itemId: "pkg-1", userId: "", packageRev: 1 };
    async function attempts(userId: string, scores: number[]) {
      // A course of its own for these attempts, so no test leans on one another made.
      const c = { id: await course(site, { title: `C21 holder ${userId.slice(0, 6)}` }) };
      for (const [i, s] of scores.entries())
        await site.q(
          `insert into scorm_attempts (course_id, item_id, user_id, package_id, package_rev, number, data, started_at) values ($1, 'pkg-1', $2, $3, 1, $4::int, $5, now() + ($4::int * interval '1 second'))`,
          [
            c?.id,
            userId,
            crypto.randomUUID(),
            i + 1,
            JSON.stringify({ "cmi.core.lesson_status": "completed", "cmi.core.score.raw": String(s) }),
          ],
        );
      return { ...key, courseId: c?.id as string, userId };
    }
    const scormItem = (o: Record<string, unknown>) =>
      ({
        ...newItem("scorm", "Package"),
        passMark: null,
        doneWhen: "completed",
        attempts: null,
        ...o,
      }) as never;
    const info = { completionThreshold: null, masteryScore: null } as never;
    it("C21 an item set to count the best score: the best of the attempts counts", async () => {
      const u = await site.person("c-c21-best@rules.test");
      const k = await attempts(u.id, [50, 90, 70]);
      expect(
        (await itemResult(site.db, k, scormItem({ scoreCounts: "best" }), "1.2", info)).scorePercent,
      ).toBe(90);
    });
    it("C21 set to count the latest, or the first: that one counts", async () => {
      const u = await site.person("c-c21-order@rules.test");
      const k = await attempts(u.id, [50, 90, 70]);
      expect(
        (await itemResult(site.db, k, scormItem({ scoreCounts: "latest" }), "1.2", info)).scorePercent,
      ).toBe(70);
      expect(
        (await itemResult(site.db, k, scormItem({ scoreCounts: "first" }), "1.2", info)).scorePercent,
      ).toBe(50);
    });
    it("C21 an item with a limit on attempts: the attempts left are the limit less those made, never below nought", async () => {
      const u = await site.person("c-c21-limit@rules.test");
      const k = await attempts(u.id, [50, 60, 70]);
      expect((await itemResult(site.db, k, scormItem({ attempts: 5 }), "1.2", info)).attemptsLeft).toBe(2);
      expect((await itemResult(site.db, k, scormItem({ attempts: 2 }), "1.2", info)).attemptsLeft).toBe(0);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "C22 a learner's evidence cannot be changed while it waits or once accepted, and handing in needs a file or a note",
  () => {
    async function task(tag: string) {
      const ev = {
        ...newItem("evidence", "Show your work"),
        task: "Upload a photo of your finished work.",
      } as unknown as { id: string };
      const { p, c } = await learnerOn(tag, [page("A"), ev]);
      const learner = { id: p.id, name: "Learner", email: p.email };
      const save = (note: string, handIn: boolean) =>
        saveEvidence(site.services, learner, c, ev.id, { note, files: [], handIn });
      return { p, c, ev, save };
    }
    const setStatus = (userId: string, itemId: string, status: string) =>
      site.q(
        `update evidence_submissions s set status = $3 from enrolments e where e.id = s.enrolment_id and e.user_id = $1 and s.item_id = $2`,
        [userId, itemId, status],
      );
    it("C22 evidence waiting to be marked: a change is refused", async () => {
      const { save } = await task("c22-waiting");
      expect((await save("My work", true)).ok).toBe(true);
      expect((await save("Changed", false)).ok).toBe(false);
    });
    it("C22 evidence accepted: a change is refused", async () => {
      const { p, ev, save } = await task("c22-accepted");
      await save("My work", true);
      await setStatus(p.id, ev.id, "accepted");
      expect((await save("Changed", false)).ok).toBe(false);
    });
    it("C22 evidence sent back for more: it can be changed", async () => {
      const { p, ev, save } = await task("c22-more");
      await save("My work", true);
      await setStatus(p.id, ev.id, "more");
      expect((await save("Added more", false)).ok).toBe(true);
    });
    it("C22 handing in with neither a file nor a note: refused", async () => {
      const { save } = await task("c22-empty");
      expect((await save("", true)).ok).toBe(false);
    });
  },
);
