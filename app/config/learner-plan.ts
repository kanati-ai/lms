import * as z from "zod";
import { type Course, type CourseSize, fadeOf, type Item, moduleName } from "./course-model";
import { courseSize } from "./course-size";
import {
  courseTime,
  goLine,
  isLesson,
  itemTimes,
  moduleMinutes,
  nextPage,
  timeLeft,
  timeWords,
  type ViewPage,
  viewPages,
  viewParts,
  waitingPage,
} from "./course-view";
import { evidenceDoneWhen, isOptional, type Waiting, waitWords } from "./done-rule";

/**
 * A learner's plan for a course and the follow-up quizzes after it (docs/features/learner-plan.md, decision 0073).
 * Starting a course asks up to three quick questions (their role, how much they know, when suits them for a
 * reminder) and turns the answers into a plan: the modules, any the needs check showed they know, and the date they
 * will finish at a steady pace. After the course, short follow-up quizzes come back about a week and a month later,
 * and for outcomes marked as fading quickly about 3 and 6 months later too. Shared by the server, which decides, and
 * the pages, which show it. Nothing here reads or writes anything.
 */

// ---- The learner's answers ----

export const KNOW_LEVELS = ["new", "some", "lots"] as const;
export type KnowLevel = (typeof KNOW_LEVELS)[number];

/** How much the learner knows already, as they are offered it. */
export const KNOW_CHOICES: Record<KnowLevel, { label: string; hint: string }> = {
  new: { label: "It's new to me", hint: "Start from the beginning" },
  some: { label: "I know some of it", hint: "Answer a few questions and skip the modules you already know" },
  lots: { label: "I do this every day", hint: "Answer a few questions; you may skip most of it" },
};

export const REMINDER_SLOTS = ["morning", "lunch", "evening", "none"] as const;
export type ReminderSlot = (typeof REMINDER_SLOTS)[number];

/**
 * When a learner can be reminded, on working days. The site sends its emails on the hour, so each time is on the
 * hour: an email set for 7am goes out between 7 and 8 at the latest.
 */
export const REMINDER_TIMES: Record<
  Exclude<ReminderSlot, "none">,
  { label: string; hour: number; time: string }
> = {
  morning: { label: "Before work", hour: 7, time: "7am" },
  lunch: { label: "At lunch", hour: 12, time: "12 noon" },
  evening: { label: "In the evening", hour: 19, time: "7pm" },
};

/** A plan as it is stored with the learner's place on the course. */
export const planSchema = z.object({
  /** The role they chose from the course's audience options; "" when the course has none or they chose none. */
  role: z.string().max(60),
  know: z.enum(KNOW_LEVELS),
  when: z.enum(REMINDER_SLOTS),
  /** Modules the needs check showed they already know: their lessons are counted as done. */
  known: z.array(z.string().max(40)).max(100),
  madeAt: z.string().max(40),
});
export type Plan = z.infer<typeof planSchema>;

/** A stored plan, or null when there is none or it cannot be read. */
export function planFrom(value: unknown): Plan | null {
  const r = planSchema.safeParse(value);
  return r.success ? r.data : null;
}

/** The answers a starting form sends, with anything unknown replaced by the defaults. */
export function choicesFrom(
  get: (name: string) => string | null,
  doc: Course,
): { role: string; know: KnowLevel; when: ReminderSlot } {
  const roles = audienceOptions(doc).map((r) => r.label);
  const role = get("role") ?? "";
  const know = get("know") ?? "";
  const when = get("when") ?? "";
  return {
    role: roles.includes(role) ? role : (roles[0] ?? ""),
    know: (KNOW_LEVELS as readonly string[]).includes(know) ? (know as KnowLevel) : "new",
    when: (REMINDER_SLOTS as readonly string[]).includes(when) ? (when as ReminderSlot) : "morning",
  };
}

/** The roles a course offers its learners when they start (none for most courses). */
export const audienceOptions = (doc: Course) =>
  (doc.details.audienceOptions ?? []).filter((r) => r.label.trim() !== "");

// ---- The plan ----

/** Minutes a day the plan expects, by course size. A quick course is done in one go, so has no plan. */
export const PACE: Record<CourseSize, number | null> = { S: null, M: 10, L: 30 };

/** The items that are lessons in the plan: what counts towards finishing (course-view.ts, isLesson). */
export const lessonsIn = (items: readonly Item[]) => items.filter(isLesson);

/**
 * "1 lesson · about 1 minute", "3 lessons · about 1 hour 35 minutes": a module's lessons and time on the plan, the time
 * written as every screen writes it (decision 0081).
 */
export const lessonsAndMinutes = (lessons: number, minutes: number) =>
  `${lessons} ${lessons === 1 ? "lesson" : "lessons"} · about ${timeWords(minutes)}`;

/**
 * A day of the plan in words: its lessons and their minutes, then what falls on it, a title the course uses more than
 * once named with its module ("Check your understanding (Module 2)"), and a live session with its time and length,
 * which is not in the day's minutes (decision 0081).
 */
export function dayLine(day: PlanDay, repeated: readonly string[]): string {
  const lessons = day.lessons.filter((l) => !l.session);
  const sessions = day.lessons.filter((l) => l.session);
  const name = (l: PlanDay["lessons"][number]) =>
    repeated.includes(l.title.trim().toLowerCase()) && l.moduleNumber
      ? `${l.title} (Module ${l.moduleNumber})`
      : l.title;
  const parts: string[] = [];
  if (lessons.length) {
    const counted = lessons.filter((l) => l.lesson).length;
    const head = counted ? lessonsAndMinutes(counted, day.minutes) : `About ${timeWords(day.minutes)}`;
    parts.push(`${head}: ${lessons.map(name).join(", ")}`);
  }
  for (const s of sessions)
    parts.push(
      `Live session at ${s.session?.time ?? ""}: ${name(s)}${s.session?.minutes ? `, ${timeWords(s.session.minutes)}` : ""}`,
    );
  return parts.join(". ");
}

/**
 * Modules a needs check can show the learner knows: ones that end in practice questions and hold nothing but pages,
 * videos and documents besides, so every lesson in them can be counted as done. The exam never is.
 */
export function checkableModules(doc: Course): { id: string; title: string; checks: Item[] }[] {
  // Numbered as the course home numbers them: modules with something in them, the exam not counted.
  let number = 0;
  return doc.modules.flatMap((m) => {
    if (m.items.length > 0 && !m.items.every((i) => i.kind === "exam")) number += 1;
    const checks = m.items.filter((i) => i.kind === "check");
    const lessons = lessonsIn(m.items);
    const plain = lessons.every((i) => i.kind === "page" || i.kind === "video" || i.kind === "document");
    return checks.length > 0 && lessons.length > 0 && plain
      ? [{ id: m.id, title: moduleName(number, m.title), checks }]
      : [];
  });
}

/** The day in the UK, as YYYY-MM-DD. */
export function ukDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(at);
}

/** A UK day moved on by some days, as YYYY-MM-DD. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday to Friday: the plan uses working days only. */
export const workingDay = (day: string) => {
  const w = new Date(`${day}T12:00:00Z`).getUTCDay();
  return w !== 0 && w !== 6;
};

/** The working day on or after this one. */
export function nextWorkingDay(day: string): string {
  let d = day;
  while (!workingDay(d)) d = addDays(d, 1);
  return d;
}

export type PlanModule = {
  id: string;
  title: string;
  /** The module's number as the learner sees it, or 0 for the exam. */
  number: number;
  test: boolean;
  lessons: number;
  minutes: number;
  /** Lessons in it still to do. */
  left: number;
  /** The needs check showed they know it. */
  known: boolean;
};

/**
 * Where a live session the learner must attend falls on their plan (decision 0081): its own day and time, the one they
 * booked or else the one with places; or why it has none, so the plan can give no finish date and say what to do.
 */
export type SessionPlace =
  | { day: string; time: string; booked: boolean; held?: boolean }
  | { day: null; why: BlockedWhy };

/**
 * Why a required session has no day on the plan: it is full, it started without a place for the learner, it has no
 * date, or the learner was marked as not attending it.
 */
export type BlockedWhy = "full" | "no-date" | "started" | "missed";

export type PlanDay = {
  day: string;
  /** The minutes of that day's lessons; a live session's own length is not counted in them. */
  minutes: number;
  /**
   * What falls on that day: its lessons, the practice checks that go with them (`lesson` false), and a live session on
   * its own date (`session`, with its time and length). `module` is the module's name, `moduleNumber` its number.
   */
  lessons: {
    id: string;
    title: string;
    module: string;
    moduleNumber: number;
    lesson: boolean;
    session?: { time: string; minutes: number };
  }[];
};

export type PlanView = {
  size: CourseSize;
  modules: PlanModule[];
  /** Lessons in the course, and how many are done or known. */
  lessons: number;
  done: number;
  /** The course's time, as every screen gives it (course-view.ts, courseTime). */
  minutes: number | null;
  minutesLeft: number;
  /** Minutes a day the plan is made for; null for a quick course, done in one go. */
  pace: number | null;
  /** The working days the lessons left fall on, at that pace, and the days of the live sessions to attend. */
  days: PlanDay[];
  /**
   * The last of those days (YYYY-MM-DD): never before the last required session, nor the last lesson. Null when nothing
   * is left for the learner to do, or when a required session has no day (`blocked`).
   */
  finish: string | null;
  /** A required live session with no day the plan can count on, and why: then there is no finish date. */
  blocked: { id: string; title: string; why: BlockedWhy } | null;
  /**
   * What the certificate waits on after the learner's last day: evidence to be accepted, or attendance to be marked.
   * The plan says so rather than promise a date for it.
   */
  awaiting: "evidence" | "attendance" | null;
  /**
   * What is next (course-view.ts, nextPage), with its minutes: `number` is the lesson it is, or for a practice check
   * the lesson it comes before; `lesson` says whether it is one.
   */
  next: {
    id: string;
    title: string;
    minutes: number;
    number: number;
    lesson: boolean;
    /** For a booked session still to come, when to go to it (course-view.ts, goLine), as every screen says it. */
    go: string | null;
  } | null;
  /**
   * When nothing is next but something waits on staff (course-view.ts, waitingPage): the item and what it waits on
   * in words (done-rule.ts, waitWords), as Home and the end of a module say it.
   */
  wait: { id: string; title: string; words: string; waits: "marking" | "attendance" | "date" } | null;
};

/**
 * The required live sessions an item opens only after, by the course's rules (progress.ts): in a course taken in
 * order, every one before it; in a module that opens once the one before is complete, those of the modules before it
 * in that chain. Attendance is marked once a session starts, so the item cannot open before the session's day.
 */
export function opensAfter(doc: Course, itemId: string): string[] {
  if (doc.rules.order === "any") return [];
  const at = doc.modules.findIndex((m) => m.items.some((i) => i.id === itemId));
  if (at < 0) return [];
  const before: Item[] = [];
  if (doc.rules.order === "sequence") {
    for (const m of doc.modules.slice(0, at + 1))
      for (const it of m.items) {
        if (it.id === itemId) break;
        before.push(it);
      }
  } else
    for (let j = at; j > 0 && doc.modules[j]?.opens === "after-previous"; j--)
      before.push(...(doc.modules[j - 1]?.items ?? []));
  return before.filter((it) => it.kind === "live" && it.required).map((it) => it.id);
}

/**
 * The plan for a course (decision 0081): its modules with what is left in each; the lessons left on working days at
 * the course's pace, from today (or the next working day); and each required live session on its own date, its length
 * not counted in the day's lesson minutes. Lessons after a session in the course may be planned before it; the finish
 * is the later of the last lesson's day and the last session's. `done` is what is done by the one rule (done-rule.ts),
 * keyed by item, with when; `known` the modules a needs check showed they know; `placeId` the page they last opened,
 * for what is next; `locked` the items not open yet; `sessions` where each live session falls; `waiting` what waits on
 * staff. Optional items are not planned: they are not in the course's time.
 *
 * The finish date depends only on what is done, the sessions and the day, never on the page the learner has open: a
 * practice check goes with the lesson before it, so it is planned while that lesson is still to do; and the lessons
 * done today fill today's minutes first, so finishing today's lessons does not plan more of them today.
 */
export function planView(
  doc: Course,
  opts: {
    done: Record<string, unknown>;
    known: readonly string[];
    today: string;
    placeId?: string | null;
    locked?: (itemId: string) => boolean;
    sessions?: Readonly<Record<string, SessionPlace>>;
    waiting?: Readonly<Record<string, Waiting>>;
  },
): PlanView {
  const { size } = courseSize(doc);
  const pace = PACE[size];
  const known = new Set(opts.known);
  const pages = viewPages(doc);
  const times = itemTimes(doc);
  const time = (it: Item) => times.get(it.id) ?? 0;
  const placeAt = opts.placeId ? pages.findIndex((p) => p.item.id === opts.placeId) : -1;
  // A page is left when it is not done, not in a module they know, not optional, and not a practice check they have
  // gone past: the time left, as Contents gives it.
  const isLeft = (p: ViewPage, i: number) =>
    !opts.done[p.item.id] &&
    !known.has(p.module.id) &&
    !isOptional(p.item) &&
    (isLesson(p.item) || i > placeAt);
  // The lesson a practice check goes with: the one before it in its module, or else the one after it.
  const withLesson = (p: ViewPage): ViewPage | null => {
    const mine = pages.filter((x) => x.module.id === p.module.id);
    const at = mine.indexOf(p);
    const before = mine.slice(0, at).filter((x) => isLesson(x.item));
    return before.at(-1) ?? mine.slice(at + 1).find((x) => isLesson(x.item)) ?? null;
  };
  // What the plan still places: lessons not done, and practice checks whose lesson is not done.
  const toPlan = (p: ViewPage, i: number) => {
    if (known.has(p.module.id) || isOptional(p.item) || opts.done[p.item.id]) return false;
    if (isLesson(p.item)) return !opts.done[p.item.id];
    const lesson = withLesson(p);
    return lesson ? !opts.done[lesson.item.id] : i > placeAt;
  };
  // Today's minutes already spent: lessons done today, with the practice checks that go with them. Only on a working
  // day, and never in a module the needs check showed they know.
  const doneToday = (id: string) => {
    const at = opts.done[id];
    const ms = typeof at === "string" ? Date.parse(at) : Number.NaN;
    return Number.isFinite(ms) && ukDay(new Date(ms)) === opts.today;
  };
  const usedToday = workingDay(opts.today)
    ? pages
        .filter((p) => !known.has(p.module.id) && !isOptional(p.item) && p.item.kind !== "live")
        .filter((p) => {
          if (isLesson(p.item)) return doneToday(p.item.id);
          const lesson = withLesson(p);
          return Boolean(lesson && doneToday(lesson.item.id));
        })
        .reduce((sum, p) => sum + time(p.item), 0)
    : 0;
  let number = 0;
  const modules: PlanModule[] = [];
  const titles = new Map<string, { title: string; number: number }>();
  for (const m of doc.modules) {
    const lessons = lessonsIn(m.items);
    if (lessons.length === 0) continue;
    const test = m.items.every((i) => i.kind === "exam");
    if (!test) number += 1;
    const isKnown = known.has(m.id);
    // A module with no title of its own is called by its number (decision 0072); the exam by its own.
    const title = test ? m.title : moduleName(number, m.title);
    titles.set(m.id, { title, number: test ? 0 : number });
    modules.push({
      id: m.id,
      title,
      number: test ? 0 : number,
      test,
      lessons: lessons.length,
      minutes: moduleMinutes(times, m.items),
      left: lessons.filter((i) => !opts.done[i.id] && !isKnown).length,
      known: isKnown,
    });
  }
  const left = pages.filter(isLeft);
  const planned = pages.filter(toPlan);
  const all = pages.filter((p) => isLesson(p.item));
  const lessonsLeft = left.filter((p) => isLesson(p.item));
  // The time left as every screen gives it (`timeLeft`): what is left in each module, rounded as the module is.
  const leftIds = new Set(left.map((p) => p.item.id));
  const minutesLeft = timeLeft(times, viewParts(doc), (p) => leftIds.has(p.item.id), opts.known);
  const entry = (p: ViewPage) => ({
    id: p.item.id,
    title: p.item.title,
    module: titles.get(p.module.id)?.title ?? p.module.title,
    moduleNumber: titles.get(p.module.id)?.number ?? 0,
    lesson: isLesson(p.item),
  });
  // What the certificate waits on: evidence that staff must accept (handed in, or still to hand in), or attendance
  // still to be marked on a session already held.
  // A booked session whose day has passed waits only for its attendance to be marked.
  const held = (p: ViewPage) => {
    const place = opts.sessions?.[p.item.id];
    return (
      opts.waiting?.[p.item.id] === "attendance" &&
      Boolean(place?.day && (place.day < opts.today || ("held" in place && place.held)))
    );
  };
  let awaiting: PlanView["awaiting"] = null;
  for (const p of planned) {
    if (
      opts.waiting?.[p.item.id] === "marking" ||
      (p.item.kind === "evidence" && evidenceDoneWhen(p.item) === "accepted")
    )
      awaiting = "evidence";
    else if (held(p) && awaiting === null) awaiting = "attendance";
  }
  // Lessons fall on working days at the pace: each day takes lessons until the next would pass its minutes, and at
  // least one; a practice check goes with the lesson before it. What waits on staff is not the learner's to plan.
  const days = new Map<string, PlanDay>();
  let day = nextWorkingDay(opts.today);
  let current: PlanDay | null = usedToday > 0 ? { day, minutes: usedToday, lessons: [] } : null;
  // A page not open yet that opens only once a required session before it is attended is never planned before that
  // session's day.
  const sessionDay = (id: string) => {
    const place = opts.sessions?.[id];
    return place?.day ?? null;
  };
  for (const p of planned) {
    if (p.item.kind === "live" || opts.waiting?.[p.item.id] === "marking") continue;
    const mins = time(p.item);
    const from = opts.locked?.(p.item.id)
      ? opensAfter(doc, p.item.id)
          .filter((id) => !opts.done[id])
          .map(sessionDay)
          .reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null)
      : null;
    if (from && nextWorkingDay(from) > day) {
      if (current?.lessons.length) days.set(current.day, current);
      current = null;
      day = nextWorkingDay(from);
    }
    if (
      current &&
      pace !== null &&
      isLesson(p.item) &&
      current.minutes > 0 &&
      current.minutes + mins > pace
    ) {
      if (current.lessons.length) days.set(current.day, current);
      current = null;
      day = nextWorkingDay(addDays(day, 1));
    }
    current ??= { day, minutes: 0, lessons: [] };
    current.minutes += mins;
    current.lessons.push(entry(p));
  }
  if (current?.lessons.length) days.set(current.day, current);
  // Each required live session sits on its own date, whichever lessons come before or after it in the course.
  let blocked: PlanView["blocked"] = null;
  for (const p of planned) {
    if (p.item.kind !== "live" || held(p)) continue;
    const place = opts.sessions?.[p.item.id];
    if (!place || place.day === null) {
      blocked ??= { id: p.item.id, title: p.item.title, why: place?.why ?? "no-date" };
      continue;
    }
    const on = days.get(place.day) ?? { day: place.day, minutes: 0, lessons: [] };
    on.lessons.push({ ...entry(p), session: { time: place.time, minutes: time(p.item) } });
    days.set(place.day, on);
  }
  const sorted = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  const next = nextPage(doc, {
    done: opts.done,
    known: opts.known,
    placeId: opts.placeId ?? null,
    locked: opts.locked,
    waiting: opts.waiting,
  });
  // The lesson it is, or for a practice check the lesson it comes before (pages compared by item, as nextPage lays
  // the course out afresh).
  const nextAt = next ? pages.findIndex((p) => p.item.id === next.item.id) : -1;
  const nextNumber = next ? Math.min(all.length, all.filter((p) => pages.indexOf(p) < nextAt).length + 1) : 0;
  const waits = next ? null : waitingPage(doc, opts);
  return {
    size,
    modules,
    lessons: all.length,
    done: all.length - lessonsLeft.length,
    minutes: courseTime(doc),
    minutesLeft,
    pace,
    days: sorted,
    finish: blocked ? null : (sorted.at(-1)?.day ?? null),
    blocked,
    awaiting,
    next: next
      ? {
          id: next.item.id,
          title: next.item.title,
          minutes: time(next.item),
          number: nextNumber,
          lesson: isLesson(next.item),
          go: goLine(next, opts.waiting, new Date(`${opts.today}T12:00:00Z`)) || null,
        }
      : null,
    wait: waits
      ? {
          id: waits.page.item.id,
          title: waits.page.item.title,
          words: waitWords(waits.waits, waits.page.item.title),
          waits: waits.waits,
        }
      : null,
  };
}

/**
 * The finish in words, one way for every screen that gives it (decision 0081): `hero` heads the plan; `line` follows
 * the lessons done on Home ("3 of 7 lessons done · finish by 9 December"); `sentence` closes the end of a module's
 * lead; `next` says what to do when there is no finish date. Empty when nothing is left.
 */
export function finishWords(
  v: Pick<PlanView, "finish" | "blocked" | "awaiting">,
  certificate: boolean,
): { hero: string; sub: string; line: string; sentence: string; next: string } {
  const thing = certificate ? "certificate" : "finish";
  if (v.blocked) {
    const why =
      v.blocked.why === "full"
        ? `${v.blocked.title} is full`
        : v.blocked.why === "started"
          ? `${v.blocked.title} has started without a place for you`
          : v.blocked.why === "missed"
            ? `${v.blocked.title} was marked as not attended`
            : `${v.blocked.title} has no date yet`;
    const next =
      v.blocked.why === "no-date"
        ? `You can book ${v.blocked.title} once it has a date.`
        : v.blocked.why === "missed"
          ? "Ask for help to be offered another date."
          : "Ask for help to be offered a place, or another date.";
    return {
      hero: "No finish date yet",
      sub: `${why}.`,
      line: `no finish date yet: ${why}`,
      sentence: `There is no finish date yet: ${why}.`,
      next,
    };
  }
  const waitWords =
    v.awaiting === "evidence"
      ? `once your evidence is accepted`
      : v.awaiting === "attendance"
        ? `once your attendance is marked`
        : "";
  if (waitWords) {
    const head = certificate ? `Certificate ${waitWords}` : `Finished ${waitWords}`;
    return v.finish
      ? {
          hero: head,
          sub: `Your part done by ${dayWords(v.finish)}`,
          line: `your part done by ${shortDayWords(v.finish)} · ${certificate ? "certificate" : "finished"} ${waitWords}`,
          sentence: `At this pace your part is done by ${shortDayWords(v.finish)}, and your ${thing === "certificate" ? "certificate comes" : "course is finished"} ${waitWords}.`,
          next: "",
        }
      : {
          hero: head,
          sub: "",
          line: `${certificate ? "certificate" : "finished"} ${waitWords}`,
          sentence: `Your ${thing === "certificate" ? "certificate comes" : "course is finished"} ${waitWords}.`,
          next: "",
        };
  }
  if (!v.finish) return { hero: "", sub: "", line: "", sentence: "", next: "" };
  return {
    hero: `${certificate ? "Certificate" : "Finished"} by ${dayWords(v.finish)}`,
    sub: "",
    line: `finish by ${shortDayWords(v.finish)}`,
    sentence: `At this pace you finish by ${shortDayWords(v.finish)}.`,
    next: "",
  };
}

/** "Monday 22 December": a plan's day. */
export const dayWords = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

/** "22 December": a plan's day, short. */
export const shortDayWords = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

/**
 * What a reminder says about the learner's next lesson: which it is, how long it takes, and the date it keeps them
 * on track for (their certificate's, when the course gives one). About their real need, never about being missed.
 */
export function reminderLine(p: {
  lesson: { title: string; number: number; minutes: number; lesson?: boolean } | null;
  lessons: number;
  finish: string | null;
  certificate: boolean;
  /** What the certificate waits on after the learner's part (decision 0081): no date is promised for it. */
  awaiting?: PlanView["awaiting"];
}): string {
  if (!p.lesson) return "";
  const by = p.finish
    ? p.awaiting
      ? ` keeps you on track to do your part by ${shortDayWords(p.finish)}`
      : p.certificate
        ? ` keeps you on track for your certificate by ${shortDayWords(p.finish)}`
        : ` keeps you on track to finish by ${shortDayWords(p.finish)}`
    : "";
  return `${nextName(p.lesson, p.lessons)}. ${p.lesson.minutes} ${
    p.lesson.minutes === 1 ? "minute" : "minutes"
  }${by ? ` today${by}` : ""}.`;
}

/** "Lesson 3 of 7: Sharing personal data", or "Check your understanding (practice)" for a page that is not a lesson. */
export function nextName(next: { title: string; number: number; lesson?: boolean }, lessons: number): string {
  return next.lesson === false
    ? `${next.title} (practice)`
    : `Lesson ${next.number} of ${lessons}: ${next.title}`;
}

// ---- Follow-up quizzes ----

/** A follow-up quiz's place after the course: how many days after finishing, and the outcomes it asks about. */
export type FollowUpStep = { day: number; outcomes: number[] };

/** The outcomes that have words, by their place in the list. */
const outcomeIndexes = (doc: Course) => doc.details.outcomes.flatMap((o, i) => (o.trim() ? [i] : []));

/**
 * The follow-up quizzes a course gives (playbook F1 to F3): about a week and a month after finishing, on every
 * outcome; and for a course with outcomes marked as fading quickly, about 3 and 6 months too, on those outcomes.
 */
export function followUpSteps(doc: Course): FollowUpStep[] {
  const { defaults } = courseSize(doc);
  const all = outcomeIndexes(doc);
  const high = all.filter((i) => fadeOf(doc, i) === "high");
  const steps = new Map<number, number[]>();
  for (const day of defaults.followUpDays) steps.set(day, all);
  if (high.length) for (const day of defaults.fadingFollowUpDays) if (!steps.has(day)) steps.set(day, high);
  return [...steps.entries()].sort((a, b) => a[0] - b[0]).map(([day, outcomes]) => ({ day, outcomes }));
}

export type FollowUpState = "done" | "due" | "later" | "missed";
export type FollowUpEntry = FollowUpStep & { dueOn: string; state: FollowUpState };

/**
 * Where each follow-up stands for a learner who finished on `finished`: done once answered; due from its day until
 * the next one is due; missed once a later one is due without it answered; later before its day.
 */
export function followUpSchedule(
  steps: readonly FollowUpStep[],
  finished: Date,
  answered: readonly number[],
  now: Date,
): FollowUpEntry[] {
  const start = ukDay(finished);
  const today = ukDay(now);
  const due = (s: FollowUpStep) => addDays(start, s.day);
  return steps.map((s, i) => {
    const dueOn = due(s);
    if (answered.includes(s.day)) return { ...s, dueOn, state: "done" };
    if (dueOn > today) return { ...s, dueOn, state: "later" };
    const later = steps.slice(i + 1).some((n) => due(n) <= today);
    return { ...s, dueOn, state: later ? "missed" : "due" };
  });
}

/** Question formats a follow-up asks: answered with one tap or a few ticks, on a phone, without the page's scripts. */
export const FOLLOW_UP_FORMATS = ["single", "multiple", "truefalse"] as const;

/** A question a follow-up can draw: its id, version and the outcomes it covers. */
export type FollowUpCandidate = { id: string; version: number; outcomes: number[]; format: string };

/** How many questions a follow-up asks: one for each of its outcomes, between 3 and 5. */
export const followUpCount = (outcomes: number) => Math.min(5, Math.max(3, outcomes));

/**
 * The questions for one follow-up (playbook F5): at least one on each of its outcomes where the pool has one, then
 * more up to its count; questions not asked in an earlier follow-up first, so the next time asks about a different
 * situation. Only the formats a follow-up can ask.
 */
export function drawFollowUp(
  pool: readonly FollowUpCandidate[],
  outcomes: readonly number[],
  asked: ReadonlySet<string>,
  random: () => number,
): FollowUpCandidate[] {
  const usable = pool.filter(
    (q, i) =>
      (FOLLOW_UP_FORMATS as readonly string[]).includes(q.format) &&
      pool.findIndex((x) => x.id === q.id) === i,
  );
  const shuffled = usable
    .map((q) => ({ q, r: random() }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.q);
  // Fresh questions first, then ones asked before; within each, in random order.
  const ordered = [...shuffled.filter((q) => !asked.has(q.id)), ...shuffled.filter((q) => asked.has(q.id))];
  const relevant = ordered.filter((q) => q.outcomes.some((o) => outcomes.includes(o)));
  const n = Math.min(followUpCount(outcomes.length), relevant.length || ordered.length);
  const picked: FollowUpCandidate[] = [];
  for (const o of outcomes) {
    if (picked.length >= n) break;
    const q = relevant.find((x) => x.outcomes.includes(o) && !picked.includes(x));
    if (q) picked.push(q);
  }
  for (const q of relevant.length ? relevant : ordered) {
    if (picked.length >= n) break;
    if (!picked.includes(q)) picked.push(q);
  }
  return picked;
}

/** Results by outcome from a follow-up's answers: for each outcome, how many of its questions were right. */
export function resultsByOutcome(
  answers: readonly { outcomes: readonly number[]; correct: boolean }[],
): Record<string, { right: number; total: number }> {
  const out: Record<string, { right: number; total: number }> = {};
  for (const a of answers)
    for (const o of a.outcomes) {
      const r = out[String(o)] ?? { right: 0, total: 0 };
      out[String(o)] = r;
      r.total += 1;
      if (a.correct) r.right += 1;
    }
  return out;
}

/** "a week", "a month", "3 months", "6 months": how long after finishing a follow-up comes. */
export function afterWords(day: number): string {
  if (day <= 10) return "a week";
  if (day <= 45) return "a month";
  return `${Math.round(day / 30)} months`;
}

/**
 * The outcome a question covers: the one its own outcome names, or else those of the item it is drawn for (the
 * check or exam's "covers").
 */
export function questionOutcomes(
  doc: Course,
  ownOutcome: string,
  itemCovers: readonly number[] = [],
): number[] {
  const own = ownOutcome.trim().toLowerCase();
  if (own) {
    const i = doc.details.outcomes.findIndex((o) => o.trim().toLowerCase() === own);
    if (i >= 0) return [i];
  }
  return itemCovers.filter((i) => i < doc.details.outcomes.length);
}
