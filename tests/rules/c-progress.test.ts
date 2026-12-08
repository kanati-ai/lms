import { describe, expect, it } from "vitest";
import { blankCourse, type Course, type Item, newItem } from "~/config/course-model";
import { nextPage, waitingPage } from "~/config/course-view";
import { doneFrom, evidenceCounts, isOptional, moduleDone, mustBeDone } from "~/config/done-rule";
import { opensAfter, planView } from "~/config/learner-plan";
import { lessonCalledDone } from "~/config/lesson-done";
import { accessEnds, atSafePoint, courseProgress, dueDate, learnerStatus } from "~/config/progress";
import { walk } from "~/config/scenario";
import { secondsOf, summarise } from "~/config/scorm-runtime";
import { cleanData } from "~/server/scorm.server";

/** Area C, progress and finishing a course: the rules decided in plain code (docs/testing/rules.json). */

type Module = Course["modules"][number];
const item = (kind: Item["kind"], title: string, o: Record<string, unknown> = {}) =>
  ({ ...newItem(kind, title), ...o }) as Item;
/** A course with these modules, each a list of items, and these rules. */
function doc(
  modules: Item[][],
  rules: Partial<Course["rules"]> = {},
  moduleExtra: Partial<Module>[] = [],
): Course {
  const base = blankCourse("C course");
  const first = base.modules[0] as Module;
  return {
    ...base,
    rules: { ...base.rules, ...rules },
    modules: modules.map((items, i) => ({
      ...first,
      id: `m${i + 1}`,
      title: `Module ${i + 1}`,
      items,
      ...moduleExtra[i],
    })),
  };
}
const at = "2026-12-07T10:00:00.000Z";

describe("C1 an item is done only by the rule for its kind; an optional item or a practice check never holds things up", () => {
  const page = item("page", "Page");
  const evidence = item("evidence", "Evidence");
  const live = item("live", "Session");
  const d = doc([[page, evidence, live]]);
  it("C1 a page the learner's record says is done: done", () => {
    expect(doneFrom(d, { recorded: { [page.id]: at } })[page.id]).toBe(at);
  });
  it("C1 an optional item left undone: holds nothing up", () => {
    const optional = item("page", "Extra", { required: false });
    expect(isOptional(optional)).toBe(true);
    expect(mustBeDone(optional)).toBe(false);
  });
  it("C1 a practice check left undone: holds nothing up", () => {
    expect(mustBeDone(item("check", "Practice"))).toBe(false);
  });
  it("C1 evidence accepted, then sent back for more: no longer done", () => {
    expect(
      doneFrom(d, { recorded: {}, evidence: { [evidence.id]: { status: "accepted", at } } })[evidence.id],
    ).toBe(at);
    expect(
      doneFrom(d, { recorded: {}, evidence: { [evidence.id]: { status: "more", at } } })[evidence.id],
    ).toBeUndefined();
  });
  it("C1 a live session marked Attended, then Did not attend: no longer done", () => {
    expect(doneFrom(d, { recorded: {}, sessions: { [live.id]: { attended: "yes", at } } })[live.id]).toBe(at);
    expect(
      doneFrom(d, { recorded: {}, sessions: { [live.id]: { attended: "no", at } } })[live.id],
    ).toBeUndefined();
  });
  it("C1 a page the learner's record does not hold: not done", () => {
    expect(doneFrom(d, { recorded: {} })[page.id]).toBeUndefined();
  });
});

describe("C2 a module is done when every item that must be done in it is done", () => {
  const a = item("page", "A");
  const b = item("page", "B");
  it("C2 every item that must be done is done: the module is done", () => {
    expect(moduleDone([a, b], () => true)).toBe(true);
  });
  it("C2 one of them is not: it is not", () => {
    expect(moduleDone([a, b], (it) => it.id === a.id)).toBe(false);
  });
  it("C2 a module holding only optional items: done once all of them are", () => {
    const x = item("page", "X", { required: false });
    const y = item("page", "Y", { required: false });
    expect(moduleDone([x, y], (it) => it.id === x.id)).toBe(false);
    expect(moduleDone([x, y], () => true)).toBe(true);
  });
});

describe("C3 evidence counts as done once accepted, or once handed in where the designer chose that", () => {
  const asComes = item("evidence", "As it comes") as never;
  const handedIn = item("evidence", "Handed in", { doneWhen: "handed-in" }) as never;
  it("C3 evidence accepted: counts", () => {
    expect(evidenceCounts(asComes, "accepted")).toBe(true);
  });
  it("C3 handed in and waiting, on a task set to count once handed in: counts", () => {
    expect(evidenceCounts(handedIn, "waiting")).toBe(true);
  });
  it("C3 handed in and waiting, on a task left as it comes: does not", () => {
    expect(evidenceCounts(asComes, "waiting")).toBe(false);
  });
  it("C3 evidence sent back for more: does not", () => {
    expect(evidenceCounts(handedIn, "more")).toBe(false);
  });
});

describe("C4 progress counts required items only, and a learner's status follows from it and the due date", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
  it("C4 every required item done: Complete, even past the due date", () => {
    expect(learnerStatus({ complete: true, requiredDone: 3, started: true }, days(-5), now)).toBe("Complete");
  });
  it("C4 not complete, the due date passed yesterday: Overdue", () => {
    expect(learnerStatus({ complete: false, requiredDone: 1, started: true }, days(-1), now)).toBe("Overdue");
  });
  it("C4 not complete, due in 6 days: Due soon", () => {
    expect(learnerStatus({ complete: false, requiredDone: 1, started: true }, days(6), now)).toBe("Due soon");
  });
  it("C4 not complete, due in 8 days, something done: In progress", () => {
    expect(learnerStatus({ complete: false, requiredDone: 1, started: true }, days(8), now)).toBe(
      "In progress",
    );
  });
  it("C4 nothing done and no due date near: Not started", () => {
    expect(learnerStatus({ complete: false, requiredDone: 0, started: false }, days(30), now)).toBe(
      "Not started",
    );
  });
  it("C4 an optional item and a practice check do not change the count", () => {
    const a = item("page", "A");
    const b = item("page", "B");
    const plain = courseProgress(doc([[a, b]]), { done: {}, now, accessEndsAt: null });
    const more = courseProgress(
      doc([[a, b, item("page", "Extra", { required: false }), item("check", "Practice")]]),
      { done: {}, now, accessEndsAt: null },
    );
    expect(more.requiredTotal).toBe(plain.requiredTotal);
  });
});

describe("C5 a course is due a set number of days after enrolment or on a fixed date; access ends a set number of days after", () => {
  const enrolled = new Date("2026-12-01T09:00:00Z");
  it("C5 due 14 days after enrolment: the date 14 days on from the day of enrolment", () => {
    expect(dueDate(doc([[]], { dueKind: "days", dueDays: 14 }), enrolled)?.toISOString()).toBe(
      "2026-12-15T09:00:00.000Z",
    );
  });
  it("C5 due on a fixed date: the end of that day", () => {
    expect(dueDate(doc([[]], { dueKind: "date", dueDate: "2027-01-31" }), enrolled)?.toISOString()).toBe(
      "2027-01-31T23:59:59.000Z",
    );
  });
  it("C5 no due rule: no due date", () => {
    expect(dueDate(doc([[]], { dueKind: "none" }), enrolled)).toBeNull();
  });
  it("C5 access for 30 days: ends 30 days after enrolment; no access rule: never ends", () => {
    expect(accessEnds(doc([[]], { accessDays: 30 }), enrolled)?.toISOString()).toBe(
      "2026-12-31T09:00:00.000Z",
    );
    expect(accessEnds(doc([[]], { accessDays: null }), enrolled)).toBeNull();
  });
});

describe("C6 a learner on an older version moves to the newest only at a safe point", () => {
  const a = item("page", "A");
  const b = item("page", "B");
  const c = item("page", "C");
  const d = doc([[a, b], [c]]);
  it("C6 every module finished or untouched: the learner may move to the newest version", () => {
    expect(atSafePoint(d, { [a.id]: at, [b.id]: at })).toBe(true);
  });
  it("C6 one module half done: they stay on their version", () => {
    expect(atSafePoint(d, { [a.id]: at })).toBe(false);
  });
  it("C6 nothing done at all, or everything done: they may move", () => {
    expect(atSafePoint(d, {})).toBe(true);
    expect(atSafePoint(d, { [a.id]: at, [b.id]: at, [c.id]: at })).toBe(true);
  });
});

describe("C7 in a course taken in order, an item opens only after what comes before it", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const state = (done: Record<string, string> = {}) => ({ done, now, accessEndsAt: null });
  it("C7 a course taken in any order: nothing waits on anything", () => {
    const a = item("page", "A");
    const b = item("page", "B");
    const c = item("page", "C");
    const p = courseProgress(doc([[a, b, c]], { order: "any" }), state());
    expect([a, b, c].map((x) => p.items[x.id]?.state)).toEqual(["open", "open", "open"]);
  });
  it("C7 a course taken in order: the third item waits for the first two", () => {
    const a = item("page", "A");
    const b = item("page", "B");
    const c = item("page", "C");
    const d = doc([[a, b, c]], { order: "sequence" });
    expect(courseProgress(d, state({ [a.id]: at })).items[c.id]?.state).toBe("locked");
    expect(courseProgress(d, state({ [a.id]: at, [b.id]: at })).items[c.id]?.state).toBe("open");
  });
  it("C7 a module that opens after the one before: its items wait for that module", () => {
    const a = item("page", "A");
    const b = item("page", "B");
    const d = doc([[a], [b]], { order: "module" }, [{}, { opens: "after-previous" }]);
    expect(courseProgress(d, state()).items[b.id]?.state).toBe("locked");
    expect(courseProgress(d, state({ [a.id]: at })).items[b.id]?.state).toBe("open");
  });
  it("C7 a required live session earlier in the order: what follows waits until attendance is marked", () => {
    const live = item("live", "Session", { required: true });
    const after = item("page", "After");
    const d = doc([[live, after]], { order: "sequence" });
    expect(opensAfter(d, after.id)).toEqual([live.id]);
    expect(courseProgress(d, state()).items[after.id]?.state).toBe("locked");
  });
});

describe("C8 what is next is worked out by one rule for every screen", () => {
  const a = item("page", "A");
  const b = item("page", "B");
  const c = item("page", "C");
  it("C8 the learner's place is not done: that is next", () => {
    expect(nextPage(doc([[a, b, c]]), { done: {}, placeId: b.id })?.item.id).toBe(b.id);
  });
  it("C8 their place is done: the first page after it that is open and not done", () => {
    expect(nextPage(doc([[a, b, c]]), { done: { [b.id]: at }, placeId: b.id })?.item.id).toBe(c.id);
  });
  it("C8 an optional item in between: passed over", () => {
    const extra = item("page", "Extra", { required: false });
    expect(nextPage(doc([[a, extra, c]]), { done: { [a.id]: at }, placeId: a.id })?.item.id).toBe(c.id);
  });
  it("C8 a module the needs check showed they know: passed over", () => {
    expect(
      nextPage(doc([[a], [b], [c]]), { done: { [a.id]: at }, known: ["m2"], placeId: a.id })?.item.id,
    ).toBe(c.id);
  });
  it("C8 a page not open yet, while something open is left: passed over", () => {
    const n = nextPage(doc([[a, b, c]]), {
      done: { [a.id]: at },
      placeId: a.id,
      locked: (id) => id === b.id,
    });
    expect(n?.item.id).toBe(c.id);
  });
  it("C8 only things that wait on staff are left: nothing is next", () => {
    const ev = item("evidence", "Evidence");
    const d = doc([[a, ev]]);
    const o = { done: { [a.id]: at }, placeId: a.id, waiting: { [ev.id]: "marking" as const } };
    expect(nextPage(d, o)).toBeNull();
    expect(waitingPage(d, o)?.waits).toBe("marking");
  });
});

describe("C9 a scenario is done only when the learner's own choices reach a good ending", () => {
  const scenario = item("scenario", "Scenario", {
    steps: [
      {
        id: "step-1",
        text: "First",
        choices: [
          { id: "c-good", text: "Good", next: "end-good" },
          { id: "c-poor", text: "Poor", next: "end-poor" },
          { id: "c-on", text: "On", next: "step-2" },
        ],
      },
      { id: "step-2", text: "Second", choices: [{ id: "c-back", text: "Back", next: "step-1" }] },
    ],
    endings: [
      { id: "end-good", text: "Well done", good: true },
      { id: "end-poor", text: "Not so good", good: false },
    ],
  }) as never;
  it("C9 choices that reach a good ending: done", () => {
    expect(walk(scenario, ["c-good"])).toEqual({ ok: true, finished: true, good: true });
  });
  it("C9 choices that reach a poor ending: not done", () => {
    expect(walk(scenario, ["c-poor"])).toMatchObject({ ok: true, finished: true, good: false });
  });
  it("C9 a choice that is not one of that decision's: refused", () => {
    expect(walk(scenario, ["c-back"])).toEqual({ ok: false });
  });
  it("C9 a choice sent after the scenario has ended: refused", () => {
    expect(walk(scenario, ["c-good", "c-poor"])).toEqual({ ok: false });
  });
  it("C9 a scenario with no endings, followed to its end: done", () => {
    const plain = item("scenario", "Plain", {
      steps: [{ id: "only-1", text: "Only", choices: [{ id: "c-any", text: "Any" }] }],
      endings: [],
    }) as never;
    expect(walk(plain, ["c-any"])).toEqual({ ok: true, finished: true, good: true });
  });
  it("C9 more choices than a path may hold: refused", () => {
    const loop = Array.from({ length: 41 }, (_, i) => (i % 2 === 0 ? "c-on" : "c-back"));
    expect(walk(scenario, loop)).toEqual({ ok: false });
  });
});

describe("C10 a course package's saved values are read into completion, pass or fail, score and time the same way", () => {
  const none = { passMark: null };
  it('C10 a SCORM 1.2 package that reports "passed": completed and passed', () => {
    expect(summarise("1.2", { "cmi.core.lesson_status": "passed" }, none)).toMatchObject({
      completion: "completed",
      success: "passed",
    });
  });
  it('C10 one that reports "failed": completed and failed; "incomplete": not completed', () => {
    expect(summarise("1.2", { "cmi.core.lesson_status": "failed" }, none)).toMatchObject({
      completion: "completed",
      success: "failed",
    });
    expect(summarise("1.2", { "cmi.core.lesson_status": "incomplete" }, none).completion).toBe("incomplete");
  });
  it("C10 a SCORM 2004 package: completion and pass or fail are read separately", () => {
    expect(
      summarise("2004", { "cmi.completion_status": "completed", "cmi.success_status": "failed" }, none),
    ).toMatchObject({ completion: "completed", success: "failed" });
  });
  it("C10 a raw score of 40 out of 50: 80 per cent", () => {
    expect(
      summarise(
        "1.2",
        { "cmi.core.score.raw": "40", "cmi.core.score.max": "50", "cmi.core.score.min": "0" },
        none,
      ).scorePercent,
    ).toBe(80);
  });
  it('C10 a pass mark of 70 on the item, a score of 65, and the package saying "passed": failed; a score of 75: passed', () => {
    const s = (raw: string) =>
      summarise("1.2", { "cmi.core.lesson_status": "passed", "cmi.core.score.raw": raw }, { passMark: 70 })
        .success;
    expect(s("65")).toBe("failed");
    expect(s("75")).toBe("passed");
  });
  it("C10 a time of 0001:30:00, and a time of PT1H30M: each an hour and a half", () => {
    expect(secondsOf("0001:30:00")).toBe(5400);
    expect(secondsOf("PT1H30M")).toBe(5400);
  });
});

describe("C11 a course package may save only its standard's own values, within sensible limits", () => {
  it("C11 values the standard names: kept", () => {
    expect(cleanData({ "cmi.core.lesson_status": "completed", "cmi.suspend_data": "x" })).toEqual({
      "cmi.core.lesson_status": "completed",
      "cmi.suspend_data": "x",
    });
  });
  it("C11 a value under any other name: the whole save is refused", () => {
    expect(cleanData({ "cmi.core.lesson_status": "completed", "window.alert": "x" })).toBeNull();
  });
  it("C11 a value that is not text: refused", () => {
    expect(cleanData({ "cmi.core.score.raw": 80 })).toBeNull();
  });
  it("C11 more than a million characters in all, or more than 5,000 values: refused", () => {
    expect(cleanData({ "cmi.suspend_data": "x".repeat(1_000_001) })).toBeNull();
    expect(
      cleanData(
        Object.fromEntries(Array.from({ length: 5_001 }, (_, i) => [`cmi.interactions.${i}.id`, "a"])),
      ),
    ).toBeNull();
  });
});

describe("C20 a plan puts lessons on working days at the course's pace and each required session on its own date", () => {
  /** A course of the size whose pace is 10 minutes a day, with lessons of these lengths and any other items. */
  function sized(minutes: number[], more: Item[] = []) {
    const lessons = minutes.map((m, i) => item("page", `Lesson ${i + 1}`, { minutes: m }));
    const d = doc([[...lessons, ...more]]);
    d.details = { ...d.details, size: "M" } as Course["details"];
    return { d, lessons };
  }
  const weekday = (day: string) => [1, 2, 3, 4, 5].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
  it("C20 every lesson falls on a day from Monday to Friday", () => {
    const { d } = sized(Array(12).fill(6));
    const plan = planView(d, { done: {}, known: [], today: "2026-12-09" });
    expect(plan.days.length).toBeGreaterThan(5);
    expect(plan.days.every((x) => weekday(x.day))).toBe(true);
  });
  it("C20 a plan made on a Saturday: its first lesson is on Monday", () => {
    const { d } = sized([6, 6]);
    expect(planView(d, { done: {}, known: [], today: "2026-12-12" }).days[0]?.day).toBe("2026-12-14");
  });
  it("C20 a day takes lessons until the next would pass the course's pace, and always at least one", () => {
    const { d } = sized([4, 4, 4, 25]);
    const days = planView(d, { done: {}, known: [], today: "2026-12-07" }).days;
    expect(days.map((x) => x.lessons.length)).toEqual([2, 1, 1]);
    expect(days[2]?.minutes).toBe(25);
  });
  it("C20 a required live session: on its own date, whatever the pace", () => {
    const live = item("live", "Session", { required: true, minutes: 120 });
    const { d } = sized([4], [live]);
    const plan = planView(d, {
      done: {},
      known: [],
      today: "2026-12-07",
      sessions: { [live.id]: { day: "2026-12-18", time: "10:00", booked: true } },
    });
    const on = plan.days.find((x) => x.day === "2026-12-18");
    expect(on?.lessons.map((l) => l.id)).toContain(live.id);
  });
  it("C20 the finish is the later of the last lesson's day and the last required session's", () => {
    const live = item("live", "Session", { required: true });
    const { d } = sized([4], [live]);
    const plan = planView(d, {
      done: {},
      known: [],
      today: "2026-12-07",
      sessions: { [live.id]: { day: "2026-12-18", time: "10:00", booked: true } },
    }) as unknown as Record<string, unknown>;
    expect(plan.finish).toBe("2026-12-18");
    const early = planView(d, {
      done: {},
      known: [],
      today: "2026-12-07",
      sessions: { [live.id]: { day: "2026-12-07", time: "10:00", booked: true } },
    }) as unknown as Record<string, unknown>;
    expect(early.finish).toBe("2026-12-07");
  });
});

describe("C23 the screen after a lesson calls it done only when it counts as done for the course", () => {
  it("C23 a page that needs Mark as done, left unmarked: not called done", () => {
    expect(lessonCalledDone({ kind: "page", doneWhen: "marked" }, undefined)).toBe(false);
    expect(lessonCalledDone({ kind: "page", doneWhen: "marked" }, "started")).toBe(false);
  });
  it("C23 the same page, marked: called done", () => {
    expect(lessonCalledDone({ kind: "page", doneWhen: "marked" }, "done")).toBe(true);
  });
  it("C23 a page done on reaching its end: called done", () => {
    expect(lessonCalledDone({ kind: "page", doneWhen: "seen" }, undefined)).toBe(true);
    expect(lessonCalledDone({ kind: "page" }, undefined)).toBe(true);
  });
  it("C23 evidence not yet accepted, and a live session not yet attended: not called done", () => {
    expect(lessonCalledDone({ kind: "evidence" }, "submitted")).toBe(false);
    expect(lessonCalledDone({ kind: "live" }, "booked")).toBe(false);
    expect(lessonCalledDone({ kind: "evidence" }, "done")).toBe(true);
  });
});
