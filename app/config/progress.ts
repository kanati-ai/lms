import { type Course, type Item, ownTitle } from "./course-model";

/**
 * A learner's progress through a course under its rules (docs/features/courses.md): which modules and items
 * are open, what is done, and whether the course is complete. Shared by the server, which decides, and the
 * course page, which shows it. Knowledge checks never count.
 */

export interface LearnerState {
  /** Items done, with when: pages, videos and documents marked done, SCORM items done, exams passed. */
  done: Record<string, string>;
  now: Date;
  accessEndsAt: Date | null;
}

export type ItemStatus = { state: "done" | "open" | "locked"; reason?: string };

export interface Progress {
  modules: Record<string, { open: boolean; reason?: string; complete: boolean }>;
  items: Record<string, ItemStatus>;
  requiredTotal: number;
  requiredDone: number;
  percent: number;
  finalExamId: string | null;
  complete: boolean;
  accessEnded: boolean;
}

const longDate = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

/** Items that count towards completion: required items other than knowledge checks. */
export const counts = (it: Item) => it.required && it.kind !== "check";

export function courseProgress(course: Course, st: LearnerState): Progress {
  const isDone = (it: Item) => Boolean(st.done[it.id]);
  const accessEnded = st.accessEndsAt !== null && st.accessEndsAt.getTime() < st.now.getTime();
  const exams = course.modules.flatMap((m) => m.items.filter((i) => i.kind === "exam"));
  const finalExamId = exams.at(-1)?.id ?? null;
  const modules: Progress["modules"] = {};
  const items: Progress["items"] = {};
  const today = st.now.toISOString().slice(0, 10);
  let earlierRequiredNotDone: Item | null = null;

  course.modules.forEach((m, i) => {
    const prev = course.modules[i - 1];
    const complete = m.items.filter(counts).every(isDone);
    let open = true;
    let reason: string | undefined;
    if (accessEnded) {
      open = false;
      reason = `Your access ended on ${longDate(st.accessEndsAt as Date)}.`;
    } else if (m.opens === "date" && m.opensOn && m.opensOn > today) {
      open = false;
      reason = `Opens on ${longDate(new Date(`${m.opensOn}T12:00:00Z`))}.`;
    } else if (
      course.rules.order !== "any" &&
      m.opens === "after-previous" &&
      prev &&
      !(modules[prev.id]?.complete && modules[prev.id]?.open)
    ) {
      open = false;
      // By its own title, or by the number the course home gives it (modules with something in them, the final
      // test not counted) while it has none.
      const n = course.modules
        .slice(0, i)
        .filter((x) => x.items.length > 0 && !x.items.every((y) => y.kind === "exam")).length;
      reason = `Opens when ${ownTitle(prev.title) ? `"${ownTitle(prev.title)}"` : `Module ${n}`} is complete.`;
    }
    modules[m.id] = { open, reason, complete: complete && open };
    for (const it of m.items) {
      if (isDone(it)) items[it.id] = { state: "done" };
      else if (!open) items[it.id] = { state: "locked", reason };
      else if (course.rules.order === "sequence" && earlierRequiredNotDone)
        items[it.id] = { state: "locked", reason: `Opens when "${earlierRequiredNotDone.title}" is done.` };
      else items[it.id] = { state: "open" };
      if (counts(it) && !isDone(it) && !earlierRequiredNotDone) earlierRequiredNotDone = it;
    }
  });

  const required = course.modules.flatMap((m) => m.items.filter(counts));
  const requiredDone = required.filter(isDone).length;
  const examPassed = finalExamId !== null && Boolean(st.done[finalExamId]);
  const allRequired = requiredDone === required.length;
  const complete =
    course.rules.completion === "required"
      ? allRequired
      : course.rules.completion === "exam"
        ? examPassed
        : allRequired && examPassed;
  return {
    modules,
    items,
    requiredTotal: required.length,
    requiredDone,
    percent: required.length ? Math.round((requiredDone / required.length) * 100) : complete ? 100 : 0,
    finalExamId,
    complete,
    accessEnded,
  };
}

/** The date a course is due for a learner, from its rules and when they enrolled. */
export function dueDate(course: Course, enrolledAt: Date): Date | null {
  const r = course.rules;
  if (r.dueKind === "days" && r.dueDays) return new Date(enrolledAt.getTime() + r.dueDays * 86_400_000);
  if (r.dueKind === "date" && r.dueDate) return new Date(`${r.dueDate}T23:59:59Z`);
  return null;
}

export function accessEnds(course: Course, enrolledAt: Date): Date | null {
  return course.rules.accessDays
    ? new Date(enrolledAt.getTime() + course.rules.accessDays * 86_400_000)
    : null;
}

export type LearnerStatus = "Not started" | "In progress" | "Complete" | "Due soon" | "Overdue";

/** The status shown on a learner's course card and in the course's list of learners. */
export function learnerStatus(
  p: { complete: boolean; requiredDone: number; started: boolean },
  due: Date | null,
  now: Date,
): LearnerStatus {
  if (p.complete) return "Complete";
  if (due && due.getTime() < now.getTime()) return "Overdue";
  if (due && due.getTime() - now.getTime() < 7 * 86_400_000) return "Due soon";
  return p.started ? "In progress" : "Not started";
}

/**
 * Whether a learner on an older version may move to the newest one now: only at a safe point, when every
 * module is either finished or not yet started, so nobody is moved halfway through a module.
 */
export function atSafePoint(course: Course, done: Record<string, string>): boolean {
  return course.modules.every((m) => {
    const countable = m.items.filter(counts);
    const finished = countable.filter((it) => done[it.id]).length;
    return finished === 0 || finished === countable.length;
  });
}
