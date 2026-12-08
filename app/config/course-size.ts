import { COURSE_SIZES, type Course, type CourseSize, type Item } from "./course-model";
import { minutesOf } from "./course-stages";
import { courseTime } from "./course-view";

/**
 * Course size (docs/features/course-builder.md, "Course size"; decision 0069): every course is quick (S), standard
 * (M) or in depth (L). The designer chooses it in the builder; until they do, it is suggested from the course's
 * length. Each size carries house defaults that the course checks, Claude's briefing and the learner's journey
 * read from here, so they all agree. Nothing here reads or writes anything.
 */

export { COURSE_SIZES, type CourseSize };

/** A range of whole numbers; `max` is null where there is no upper limit. */
export type Range = { min: number; max: number | null };

export type SizeDefaults = {
  size: CourseSize;
  /** What the size is called on screen. */
  name: string;
  /** One line on what it is, beside the choice. */
  line: string;
  /** The length of the whole course, in minutes. */
  courseMinutes: Range;
  /** How many modules it has. */
  modules: Range;
  /** The length of one lesson (a page or a video), in minutes. */
  lessonMinutes: Range;
  /** The length of one module, in minutes. */
  moduleMinutes: Range;
  /** How many outcomes it has. */
  outcomes: Range;
  /** The screen it is designed for first. */
  screen: "phone" | "any" | "large";
  /** How learning is checked at the end: a short check, a final exam, or tasks that show the work done. */
  assessment: "short-check" | "final-exam" | "evidence";
  /** Whether finishing gives a certificate by default. */
  certificate: boolean;
  /** Days after finishing that a short follow-up quiz is offered. */
  followUpDays: readonly number[];
  /** The same for outcomes people forget quickly without practice. */
  fadingFollowUpDays: readonly number[];
};

const LESSON: Range = { min: 2, max: 5 };
const MODULE: Range = { min: 10, max: 20 };

export const SIZE_DEFAULTS: Record<CourseSize, SizeDefaults> = {
  S: {
    size: "S",
    name: "Quick",
    line: "Up to 15 minutes, one module, designed for phones, with a short check.",
    courseMinutes: { min: 1, max: 15 },
    modules: { min: 1, max: 1 },
    lessonMinutes: LESSON,
    moduleMinutes: MODULE,
    outcomes: { min: 1, max: 3 },
    screen: "phone",
    assessment: "short-check",
    certificate: false,
    followUpDays: [7, 30],
    // Outcomes that fade quickly get the 3 and 6 month follow-ups in every size (playbook F3, decision 0073).
    fadingFollowUpDays: [30, 90, 180],
  },
  M: {
    size: "M",
    name: "Standard",
    line: "30 to 90 minutes: a few modules of 2 to 5 minute lessons, knowledge checks, a final exam and a certificate.",
    courseMinutes: { min: 30, max: 90 },
    modules: { min: 2, max: null },
    lessonMinutes: LESSON,
    moduleMinutes: MODULE,
    outcomes: { min: 3, max: 8 },
    screen: "any",
    assessment: "final-exam",
    certificate: true,
    followUpDays: [7, 30],
    fadingFollowUpDays: [30, 90, 180],
  },
  L: {
    size: "L",
    name: "In depth",
    line: "Half a day or more, designed for larger screens: longer reading, slides, live sessions and evidence tasks.",
    courseMinutes: { min: 180, max: null },
    modules: { min: 2, max: null },
    lessonMinutes: LESSON,
    moduleMinutes: MODULE,
    outcomes: { min: 1, max: 12 },
    screen: "large",
    assessment: "evidence",
    certificate: true,
    followUpDays: [7, 30],
    fadingFollowUpDays: [30, 90, 180],
  },
};

export const sizeName = (size: CourseSize) => SIZE_DEFAULTS[size].name;
export const isCourseSize = (v: unknown): v is CourseSize => COURSE_SIZES.includes(v as CourseSize);

/** The size a length suggests: up to 15 minutes quick, up to 90 standard, more in depth; standard when unknown. */
export function suggestSize(minutes: number | null): CourseSize {
  if (minutes === null || minutes <= 0) return "M";
  if (minutes <= 15) return "S";
  if (minutes <= 90) return "M";
  return "L";
}

/**
 * Minutes an item is expected to take while it is still only a line in the outline: a lesson the middle of its
 * range, a knowledge check a few questions, an exam a quarter of an hour, a course package twenty minutes.
 */
export const OUTLINE_MINUTES: Record<Item["kind"], number> = {
  page: 4,
  video: 4,
  document: 4,
  check: 3,
  exam: 15,
  scorm: 20,
  scenario: 5,
  example: 4,
  slides: 10,
  audio: 4,
  evidence: 15,
  live: 60,
  form: 2,
};

/**
 * The length the suggestion is made from: the course's time as learners are told it (`courseTime`, decisions 0081 and
 * 0083), in which an item nobody timed takes what such an item usually takes, so the suggestion agrees with the time
 * the builder shows. While some items are not timed, the target length in the brief counts when it is longer. A
 * course with a single item and nothing to go on, and no target, has no length yet.
 */
export function sizeMinutes(doc: Course): number | null {
  const all = doc.modules.flatMap((m) => m.items);
  const { minutes, unknown } = minutesOf(all);
  const time = courseTime(doc);
  if (unknown === 0 && minutes > 0) return time ?? minutes;
  if (doc.details.durationMinutes) return Math.max(doc.details.durationMinutes, time ?? 0);
  if (all.length < 2 && minutes === 0) return null;
  return time;
}

/** The size the course's length suggests. */
export const suggestedSize = (doc: Course): CourseSize => suggestSize(sizeMinutes(doc));

/**
 * The course's size and its house defaults: the size the designer chose, or the suggested one when they have not
 * chosen (`chosen` false). The one place other code reads a course's size from.
 */
export function courseSize(doc: Course): {
  size: CourseSize;
  chosen: boolean;
  suggested: CourseSize;
  defaults: SizeDefaults;
} {
  const suggested = suggestedSize(doc);
  const stored = doc.details.size;
  const size = isCourseSize(stored) ? stored : suggested;
  return { size, chosen: isCourseSize(stored), suggested, defaults: SIZE_DEFAULTS[size] };
}
