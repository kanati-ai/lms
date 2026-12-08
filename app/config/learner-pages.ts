import { certificateExpired } from "./certificate-expiry";
import type { CourseIconData, IconBadge } from "./course-icon";
import type { Course, ItemKind } from "./course-model";
import { aboutMinutes, aboutTime, itemTimes, timeWords } from "./course-view";
import { counts, type LearnerStatus } from "./progress";

/**
 * The words and counts shared by the learner's pages (docs/features/learner-design.md, section 5): Learning,
 * Record and Home say progress and due dates the same way. Pure functions, used by the server and the pages.
 */

const TZ = "Europe/London";
const DAY = 86_400_000;

/** A course on Learning and Home: what its icon, ring, badge and details show. */
export type LearningCourse = {
  courseId: string;
  title: string;
  /** Shown under the icon when given; otherwise the title is. */
  shortName: string;
  icon: CourseIconData | null;
  status: LearnerStatus;
  /** Required items done out of required items, as a whole number from 0 to 100. */
  percent: number;
  requiredDone: number;
  requiredTotal: number;
  /** Progress as the course home says it (app/config/course-view.ts, courseFigures): modules done of the modules
   * that count, or lessons for a course of one module. */
  partsDone: number;
  partsTotal: number;
  partsUnit: "part" | "lesson";
  /** True once the person has opened the course. */
  started: boolean;
  /** Roughly how long is left, as the course home says it; null when the course's time is not known. */
  minutesLeft: number | null;
  due: string | null;
  enrolledAt: string;
};

/** The calendar day in the United Kingdom, as YYYY-MM-DD, read part by part so it is the same in every browser. */
function ukDay(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Whole calendar days from today to the day something is due: 0 today, 1 tomorrow, negative once past. */
export function daysUntil(due: string | Date, now: Date): number {
  const at = (d: Date) => Date.parse(`${ukDay(d)}T00:00:00Z`);
  return Math.round((at(new Date(due)) - at(now)) / DAY);
}

/** "14 December", with the year when it is not this year. */
export function dayText(when: string | Date, now: Date): string {
  const d = new Date(when);
  const sameYear = ukDay(d).slice(0, 4) === ukDay(now).slice(0, 4);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: TZ,
  });
}

/** "3 November 2026": a date on the record always carries its year. */
export const fullDay = (when: string | Date) =>
  new Date(when).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TZ,
  });

/** The due date in plain words. Overdue says so in words, never by colour alone. */
export function dueLine(
  course: Pick<LearningCourse, "status" | "due">,
  now: Date,
): { text: string; overdue: boolean } {
  if (!course.due) return { text: "No due date", overdue: false };
  if (course.status === "Overdue")
    return { text: `Overdue: was due ${dayText(course.due, now)}`, overdue: true };
  return { text: `Due ${dayText(course.due, now)}`, overdue: false };
}

/** A length people can take in at a glance, as every screen rounds it (app/config/course-view.ts). */
export { aboutMinutes };

/** How long is left of a course, from its length and the share of required items still to do. */
export function minutesLeft(
  minutes: number | null,
  requiredDone: number,
  requiredTotal: number,
): number | null {
  if (!minutes || minutes <= 0) return null;
  if (requiredTotal <= 0) return aboutMinutes(minutes);
  const left = Math.max(0, requiredTotal - requiredDone) / requiredTotal;
  return left === 0 ? 0 : aboutMinutes(minutes * left);
}

/** "1 of 2 modules done", or "3 of 5 lessons done" for a course of one module: the same words on every page. */
export function partsDoneWords(done: number, total: number, unit: "part" | "lesson"): string {
  // The top-level sections of a course are called modules on every screen; "part" stays the name in code. Lessons
  // are what counts towards finishing (course-view.ts, isLesson), the one unit of progress on every screen.
  const word = unit === "part" ? "module" : "lesson";
  return `${done} of ${total} ${total === 1 ? word : `${word}s`} done`;
}

/**
 * "3 of 7 lessons done · about 20 minutes left", or "Not started · about 2 hours 30 minutes" before the course is
 * opened: the time as every screen writes it (decision 0081).
 */
export function progressLine(
  course: Pick<
    LearningCourse,
    "requiredDone" | "partsDone" | "partsTotal" | "partsUnit" | "started" | "minutesLeft"
  >,
): string {
  const fresh = !course.started && course.requiredDone === 0 && course.partsDone === 0;
  const done = fresh ? "Not started" : partsDoneWords(course.partsDone, course.partsTotal, course.partsUnit);
  if (!course.minutesLeft) return done;
  return `${done} · ${aboutTime(course.minutesLeft)}${fresh ? "" : " left"}`;
}

/** The button that opens the course: Start before it has been opened, Continue after. */
export const openWord = (course: Pick<LearningCourse, "started" | "requiredDone">) =>
  course.started || course.requiredDone > 0 ? "Continue" : "Start";

/** The badge on a course's icon: overdue, or the days left when it is due within seven days. */
export function iconBadge(course: Pick<LearningCourse, "status" | "due">, now: Date): IconBadge | undefined {
  if (course.status === "Overdue") return "overdue";
  if (course.status === "Due soon" && course.due)
    return { dueInDays: Math.max(0, daysUntil(course.due, now)) };
  return undefined;
}

/** The courses still to do, in the order they were assigned (oldest first), which never changes as they are worked on. */
export function inAssignedOrder<
  T extends Pick<LearningCourse, "courseId" | "title" | "status" | "enrolledAt">,
>(courses: readonly T[]): T[] {
  return courses
    .filter((c) => c.status !== "Complete")
    .sort(
      (a, b) =>
        a.enrolledAt.localeCompare(b.enrolledAt) ||
        a.title.localeCompare(b.title, "en-GB") ||
        a.courseId.localeCompare(b.courseId),
    );
}

export type LearningCounts = { toDo: number; overdue: number; dueThisWeek: number };

/** How many courses are left, how many of them are overdue, and how many are due within seven days. */
export function learningCounts(courses: readonly Pick<LearningCourse, "status">[]): LearningCounts {
  const open = courses.filter((c) => c.status !== "Complete");
  return {
    toDo: open.length,
    overdue: open.filter((c) => c.status === "Overdue").length,
    dueThisWeek: open.filter((c) => c.status === "Due soon").length,
  };
}

/** "9 courses to do · 1 overdue · 1 due this week": the parts that are nought are left out. */
export function countsLine(counts: LearningCounts): string {
  const parts = [`${counts.toDo} ${counts.toDo === 1 ? "course" : "courses"} to do`];
  if (counts.overdue > 0) parts.push(`${counts.overdue} overdue`);
  if (counts.dueThisWeek > 0) parts.push(`${counts.dueThisWeek} due this week`);
  return parts.join(" · ");
}

// ---- Record ----

/** "2 CPD hours", "1 CPD hour", "1.5 CPD hours". */
export function cpdText(hours: number): string {
  const tidy = Math.round(hours * 100) / 100;
  return `${tidy} CPD ${tidy === 1 ? "hour" : "hours"}`;
}

/** How long a certificate is valid, in plain words. */
export function validityText(expiresAt: string | null, now: Date): string {
  if (!expiresAt) return "does not expire";
  return certificateExpired(expiresAt, now)
    ? `expired ${fullDay(expiresAt)}`
    : `valid to ${fullDay(expiresAt)}`;
}

/** The line under a completed course: its CPD hours and, when it gave a certificate, how long that is valid. */
export function earnedLine(
  cpdHours: number | null,
  certificate: { expiresAt: string | null } | null,
  now: Date,
) {
  const parts: string[] = [];
  if (cpdHours) parts.push(cpdText(cpdHours));
  if (certificate) parts.push(validityText(certificate.expiresAt, now));
  const line = parts.join(" · ");
  return line ? line.charAt(0).toUpperCase() + line.slice(1) : "";
}

export type RecordSummary = { completed: number; certificates: number; cpdHours: number };

/** What a record adds up to: courses completed, certificates held and CPD hours earned on completed courses. */
export function recordSummary(
  rows: readonly { completed: boolean; cpdHours: number | null; certificate: unknown | null }[],
): RecordSummary {
  const done = rows.filter((r) => r.completed);
  return {
    completed: done.length,
    certificates: rows.filter((r) => r.certificate).length,
    cpdHours: Math.round(done.reduce((sum, r) => sum + (r.cpdHours ?? 0), 0) * 100) / 100,
  };
}

/** "3 courses completed · 3 certificates · 3.5 CPD hours". */
export function recordLine(s: RecordSummary): string {
  return [
    `${s.completed} ${s.completed === 1 ? "course" : "courses"} completed`,
    `${s.certificates} ${s.certificates === 1 ? "certificate" : "certificates"}`,
    cpdText(s.cpdHours),
  ].join(" · ");
}

/** A person's latest result in a course's exam, in words. */
export const examText = (exam: { passed: boolean | null; percent: number | null }) =>
  `${exam.passed ? "Passed" : "Not passed"}${exam.percent === null ? "" : `, ${exam.percent}%`}`;

// ---- Catalogue cards and the course home ----

/**
 * White words on a cover: the cover's colours need only give 3 to 1 with white, its top left corner is lit, and
 * words can cross the white symbol itself. So each piece of text gets a dark layer of this colour behind it, strong
 * enough that white on it keeps at least 4.5 to 1 even where the cover underneath is pure white
 *
 */
export const COVER_INK = "#0a1432";
export const COVER_SHADE = {
  /** Behind the category and the way back, which sit on the lit corner. */
  label: 0.6,
  /** Behind the title and the one-line summary, at its weakest. */
  words: 0.6,
  /** The strip along the bottom, which holds the smallest words. */
  strip: 0.64,
} as const;

/** The dark layer as a colour for a style: the ink at a strength from 0 to 1. */
export function coverShade(strength: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(COVER_INK.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${strength})`;
}

/** Where a person stands with a course, which decides the one button they are offered. */
export type Standing =
  /** Not on the course, and may enrol themselves. */
  | "can-enrol"
  /** Not on the course, and only an administrator can put them on it. */
  | "assigned-only"
  /** On the course and not yet opened it. */
  | "not-started"
  /** On the course and under way. */
  | "begun"
  | "completed";

/** Where an enrolled person stands, from their enrolment. */
export const enrolledStanding = (finished: boolean, started: boolean): Standing =>
  finished ? "completed" : started ? "begun" : "not-started";

/** Where someone not on the course stands. */
export const offeredStanding = (canEnrol: boolean): Standing => (canEnrol ? "can-enrol" : "assigned-only");

/** Said in place of a button when a person cannot enrol themselves. */
export const ASSIGNED_ONLY = "Assigned by an administrator";

/**
 * The catalogue card's one button: Start (which enrols first where the person is not yet on the course), Continue
 * for a course already begun, Open for one already completed. Null when the person cannot enrol themselves.
 */
export function cardButton(standing: Standing): { word: string; enrols: boolean } | null {
  if (standing === "assigned-only") return null;
  if (standing === "can-enrol") return { word: "Start", enrols: true };
  return {
    word: standing === "begun" ? "Continue" : standing === "completed" ? "Open" : "Start",
    enrols: false,
  };
}

/** The course home's one button, in fuller words than the card's. Null when the person cannot enrol themselves. */
export function pageButton(standing: Standing): { word: string; enrols: boolean } | null {
  if (standing === "assigned-only") return null;
  if (standing === "can-enrol") return { word: "Enrol and start", enrols: true };
  return {
    word: standing === "begun" ? "Continue" : standing === "completed" ? "Open the course" : "Start course",
    enrols: false,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2 hours 30 minutes · 5 modules": a course's length and its modules, leaving out whichever it does not have. */
export function lengthLine(minutes: number | null, parts: number, atLeast = false): string {
  const out: string[] = [];
  // "8+ minutes": at least eight, some pages having no time to add, as the course home says it.
  if (minutes && minutes > 0) out.push(atLeast ? `${minutes}+ minutes` : timeWords(minutes));
  if (parts > 0) out.push(plural(parts, "module", "modules"));
  return out.join(" · ");
}

/** "Certificate · 1.5 CPD hours": what a course gives, leaving out whichever it does not. */
export function earnsLine(certificate: boolean, cpdHours: number | null): string {
  const out: string[] = [];
  if (certificate) out.push("Certificate");
  if (cpdHours) out.push(cpdText(cpdHours));
  return out.join(" · ");
}

/** A part of a course as the course home lists it. */
export type CoursePart = {
  id: string;
  title: string;
  kind: ItemKind;
  /** Done, the next one to do, or still to come. */
  state: "done" | "next" | "to-come";
  /** Roughly how long it takes; null when the course gives no length. */
  minutes: number | null;
  /** For an exam, how many questions it asks; null for anything else, or an exam with none set. */
  questions: number | null;
};

/**
 * A course's parts in order: its required items (knowledge checks and optional items are not parts, the same
 * count the ring uses). Each is done, next or still to come: the next is the first one not yet done, and there is
 * none once the course is finished. Each has its time as every screen gives it (course-view.ts, itemTimes).
 */
export function courseParts(
  course: Course,
  done: Readonly<Record<string, string>>,
  finished = false,
): CoursePart[] {
  const items = course.modules.flatMap((m) => m.items.filter(counts));
  const times = itemTimes(course);
  let nextGiven = false;
  return items.map((it) => {
    const isDone = finished || Boolean(done[it.id]);
    const state = isDone ? "done" : nextGiven ? "to-come" : "next";
    if (state === "next") nextGiven = true;
    const questions = it.kind === "exam" ? it.plan.reduce((sum, p) => sum + p.count, 0) : 0;
    return {
      id: it.id,
      title: it.title,
      kind: it.kind,
      state,
      minutes: times.get(it.id) ?? null,
      questions: questions > 0 ? questions : null,
    };
  });
}

/** "10 questions · about 8 minutes", "about 10 minutes", or nothing when neither is known. */
export function partLine(part: Pick<CoursePart, "minutes" | "questions">): string {
  const out: string[] = [];
  if (part.questions) out.push(plural(part.questions, "question", "questions"));
  // In hours and minutes past the hour, as every screen gives a time ("about 2 hours 45 minutes").
  if (part.minutes) out.push(aboutTime(part.minutes));
  return out.join(" · ");
}

/** The pass mark of the exam a course ends with (its last exam, when that exam counts); null when it has none. */
export function finalPassMark(course: Course): number | null {
  const exams = course.modules.flatMap((m) => m.items.filter((i) => i.kind === "exam"));
  const last = exams.at(-1);
  if (last?.kind !== "exam") return null;
  return last.required || course.rules.completion !== "required" ? last.passMark : null;
}

/** "2 of 5 parts done · about 20 minutes left" on the course home, which has room for the whole word. */
export function progressLineLong(
  course: Pick<
    LearningCourse,
    "requiredDone" | "partsDone" | "partsTotal" | "partsUnit" | "started" | "minutesLeft"
  >,
): string {
  return progressLine(course).replace(/ min\b/, course.minutesLeft === 1 ? " minute" : " minutes");
}
