import { type Course, type Item, type Module, moduleName } from "./course-model";
import { OUTLINE_MINUTES } from "./course-size";
import { itemMinutes } from "./course-stages";
import { goWords, isOptional, moduleDone, onStaff, shownDone, type Waiting, waitWords } from "./done-rule";
import { counts } from "./progress";
import type { Question } from "./questions";

/**
 * The learner's course view (docs/features/course-view.md, decision 0022): how a course is laid out as parts and
 * pages, where "Go over it" and a result's topics lead, and when the carry-on screen shows. Shared by the server
 * and the screens; nothing here reads or writes anything.
 */

/** One page of the course view, in course order. */
export type ViewPage = {
  item: Item;
  module: Module;
  /** The page's part, from 1; for the exam, the number after the last part. */
  part: number;
  /** Its place in its part, from 1, and how many pages the part has. */
  n: number;
  of: number;
  /** True for the exam: an exam alone in its part. */
  test: boolean;
};

/** A part as the learner sees it: a module, or the exam when the module holds nothing but an exam. */
export type ViewPart = { module: Module; number: number; test: boolean; pages: ViewPage[] };

const isTest = (m: Module) => m.items.length > 0 && m.items.every((i) => i.kind === "exam");

/** The course as parts and pages. A part that holds nothing but an exam is the exam, numbered after the rest. */
export function viewParts(doc: Course): ViewPart[] {
  let number = 0;
  return doc.modules
    .filter((m) => m.items.length > 0)
    .map((m) => {
      const test = isTest(m);
      if (!test) number += 1;
      const part = test ? number + 1 : number;
      return {
        module: m,
        number: part,
        test,
        pages: m.items.map((item, i) => ({ item, module: m, part, n: i + 1, of: m.items.length, test })),
      };
    });
}

export const viewPages = (doc: Course): ViewPage[] => viewParts(doc).flatMap((p) => p.pages);

/** How many parts a course has, not counting an exam. */
export const partCount = (doc: Course) => viewParts(doc).filter((p) => !p.test).length;

// ---- One figure for each thing, on every screen (docs/features/course-view.md, section 14) ----

/**
 * A lesson: an item that counts towards finishing (required, and not a practice check). Progress is counted in
 * lessons on every screen, Contents, the course home, Learning, Home, the plan and reminders alike; "page" only says
 * where the learner is ("Page 2 of 3 in this module"), and a practice check is a page but not a lesson.
 */
export const isLesson = counts;

/** A length people can take in at a glance: to the nearest five minutes from ten upwards, never less than one. */
export function aboutMinutes(minutes: number): number {
  if (minutes < 10) return Math.max(1, Math.round(minutes));
  return Math.round(minutes / 5) * 5;
}

/**
 * Each item's minutes, the one figure every screen uses: its own or worked-out time (`itemMinutes`), or for an item
 * nobody can time (an evidence task, a video with no length) what such an item usually takes. The course's time is
 * their sum, so a module's time and the time left always add up to it. The designer's length in the brief is their
 * target, not a time: spread over the items nobody timed it made one short page take half an hour.
 */
export function itemTimes(doc: Course): Map<string, number> {
  return new Map(
    doc.modules.flatMap((m) => m.items).map((it) => [it.id, itemMinutes(it) ?? OUTLINE_MINUTES[it.kind]]),
  );
}

/** Item times, keyed by item: from `itemTimes`, or as the server sent them to a learner's page. */
export type Times = ReadonlyMap<string, number>;

/**
 * A module's minutes as every screen gives them (decision 0081): the items on its way through, so not the ones the
 * designer left optional, rounded as people take a time in (`aboutMinutes`); 0 when nothing in it is timed.
 */
export function moduleMinutes(times: Times, items: readonly Item[]): number {
  const sum = items.reduce((s, it) => s + (isOptional(it) ? 0 : (times.get(it.id) ?? 0)), 0);
  return sum > 0 ? aboutMinutes(sum) : 0;
}

/**
 * The course's time in minutes as every screen says it ("about 2 hours 30 minutes"), worked out once: the sum of its
 * modules' minutes (`moduleMinutes`), so the modules a learner or a designer sees always add up to it (decision
 * 0081). Null for a course with nothing in it.
 */
export function courseTime(doc: Course): number | null {
  const times = itemTimes(doc);
  const sum = doc.modules.reduce((s, m) => s + moduleMinutes(times, m.items), 0);
  return sum > 0 ? sum : null;
}

/** "2 hours 30 minutes", "1 hour", "45 minutes": a course's time or the time left, as every screen writes it. */
export function timeWords(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} ${m === 1 ? "minute" : "minutes"}`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${h} ${h === 1 ? "hour" : "hours"}${rest ? ` ${rest} ${rest === 1 ? "minute" : "minutes"}` : ""}`;
}

/** "about 2 hours 30 minutes": the course's time, or the time left, with "about", as every screen gives it. */
export const aboutTime = (minutes: number) => `about ${timeWords(minutes)}`;

/**
 * The course's time in words, "about 45 minutes", or nothing for a course with nothing in it: the one figure the
 * learner's screens give, used by the builder, its checks, the reviewer and the preview too (decision 0083).
 */
export function courseTimeWords(doc: Course): string {
  const minutes = courseTime(doc);
  return minutes ? aboutTime(minutes) : "";
}

/**
 * The course's time for its designer: the same figure, or, while the course has nothing in it yet, its target
 * length named as the target ("target 45 minutes"), never passed off as the course's time.
 */
export function timeOrTarget(doc: Course): string {
  const time = courseTimeWords(doc);
  if (time) return time;
  return doc.details.durationMinutes ? `target ${timeWords(doc.details.durationMinutes)}` : "";
}

/** A module's time as the learner's course home gives it (`moduleMinutes`), by the same item times as the course's. */
export function moduleTime(doc: Course, module: Module): number {
  return moduleMinutes(itemTimes(doc), module.items);
}

/**
 * The time left (decision 0081): what is left in each module, by `moduleMinutes`, added up, so a learner who has done
 * nothing has the course's time left, and every screen that gives the time left (Contents, the course home, Learning,
 * Home, the end of a module and the carry-on screen) gives the same figure. `left` says whether a page is still to do.
 * A module the needs check showed the learner knows (`known`) has nothing left, its practice check included, as the
 * plan leaves it out.
 */
export function timeLeft(
  times: Times,
  parts: readonly ViewPart[],
  left: (p: ViewPage) => boolean,
  known: readonly string[] = [],
): number {
  return parts.reduce(
    (sum, part) =>
      known.includes(part.module.id)
        ? sum
        : sum +
          moduleMinutes(
            times,
            part.pages.filter(left).map((p) => p.item),
          ),
    0,
  );
}

/**
 * The minutes of a module's pages (a module's time, the next module's on the end of a module), as `moduleMinutes`
 * gives them, so the modules add up to the course's time.
 */
export const pagesMinutes = (times: Times, pages: readonly ViewPage[]) =>
  moduleMinutes(
    times,
    pages.map((p) => p.item),
  );

/**
 * What is next for a learner, the one rule behind Home's "Next", Continue on every screen, the carry-on screen, the end
 * of a module and the plan's reminders: the place, while it is not yet done; otherwise the first page after it not yet
 * done and open (a practice check after a lesson comes next; one at the place has been gone through, and an evidence
 * task or a live session at the place waits on someone else); with none, the first lesson still to do anywhere. Pages
 * in modules the needs check showed they know are passed over, and so are optional items (decision 0081): what is
 * next is always something the course needs. Pages not open yet are passed over while something open is left.
 * `after` looks only past that page (the end of a module). Null once nothing is left. On the server `nextFor` gives
 * it the learner's own inputs, so Home, Continue, the plan and the reminder name the same page.
 *
 * What waits on someone (`waiting`, done-rule.ts) is decided here too (decision 0081, amended): evidence sent back for
 * more comes first, wherever the learner's place is, as the course waits on it; what waits on staff (evidence to be
 * marked, attendance to be marked, another date after Did not attend) is never next, as nothing the learner does there
 * moves it on. When only that is left the answer is null, and `waitingPage` says what it waits on. A booked session
 * still to come waits on the learner going to it ("go"), so it is next like any lesson, and the screens name it by
 * its date (`goWords`).
 */
export function nextPage(
  doc: Course,
  o: {
    done: Readonly<Record<string, unknown>>;
    known?: readonly string[];
    placeId: string | null;
    after?: string;
    /** Items not open yet (from the course's rules); passed over while something open is left. */
    locked?: (itemId: string) => boolean;
    /** What waits on someone (done-rule.ts, `waitingOn`). */
    waiting?: Readonly<Record<string, Waiting>>;
  },
): ViewPage | null {
  const pages = viewPages(doc);
  const known = new Set(o.known ?? []);
  const held = (p: ViewPage) => onStaff(o.waiting?.[p.item.id]);
  const gone = (p: ViewPage) =>
    Boolean(o.done[p.item.id]) || known.has(p.module.id) || isOptional(p.item) || held(p);
  const open = (p: ViewPage) => !o.locked?.(p.item.id);
  const more = pages.find((p) => o.waiting?.[p.item.id] === "more" && !gone(p) && open(p));
  if (more) return more;
  const from = o.after ?? o.placeId;
  const at = from ? pages.findIndex((p) => p.item.id === from) : -1;
  const place = o.after === undefined && at >= 0 ? (pages[at] as ViewPage) : null;
  // Pages that, once opened, are gone through or wait on someone else: a practice check, evidence, a live session.
  const passes = (p: ViewPage) =>
    p.item.kind === "check" || p.item.kind === "evidence" || p.item.kind === "live";
  if (place && !gone(place) && !passes(place)) return place;
  const ahead = pages.slice(at + 1).filter((p) => !gone(p));
  const todo = pages.filter((p) => isLesson(p.item) && !gone(p));
  const opened = ahead.find(open) ?? todo.find(open);
  if (opened) return opened;
  // Nothing open is left. While something waits on staff, nothing is next: what is not open yet opens once it is done.
  if (waitingPage(doc, o)) return null;
  return ahead[0] ?? todo[0] ?? null;
}

/**
 * The first page in the course's order that the course waits on staff for (evidence or attendance to be marked, or
 * another date after Did not attend), and what it waits on; null when nothing does. Home, the end of a module and the
 * course page say it, in `waitWords`, when nothing is next (`nextPage`).
 */
export function waitingPage(
  doc: Course,
  o: {
    done: Readonly<Record<string, unknown>>;
    known?: readonly string[];
    waiting?: Readonly<Record<string, Waiting>>;
  },
): { page: ViewPage; waits: "marking" | "attendance" | "date" } | null {
  for (const p of viewPages(doc)) {
    const w = o.waiting?.[p.item.id];
    if (!onStaff(w) || o.done[p.item.id] || o.known?.includes(p.module.id) || isOptional(p.item)) continue;
    return { page: p, waits: w };
  }
  return null;
}

/**
 * What is next, when it is a booked session still to come (waiting "go"), in the words Home, the end of a module and
 * the course home all give it (`goWords`); empty otherwise.
 */
export function goLine(
  next: ViewPage | null,
  waiting: Readonly<Record<string, Waiting>> | undefined,
  now: Date,
): string {
  return next?.item.kind === "live" && waiting?.[next.item.id] === "go" ? goWords(next.item, now) : "";
}

/** "Part 2, Checking the fire exits": a page named by its part, for the course home's Continue and the carry-on screen. */
export function placeName(p: ViewPage): string {
  return p.test ? p.item.title : `Module ${p.part}, ${p.item.title}`;
}

const sameTopic = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/**
 * Whether an item teaches, so it can be gone over: not a check or an exam, and not an evidence task, a live session
 * or a feedback form, which ask something of the learner but have nothing to read again.
 */
const learnsFrom = (it: Item) => !["check", "exam", "evidence", "live", "form"].includes(it.kind);
const teaches = (it: Item, topic: string) =>
  learnsFrom(it) && (it.topics ?? []).some((t) => sameTopic(t, topic));

/** The pages that list a topic among what they teach, in course order. */
export function topicPages(doc: Course, topic: string): ViewPage[] {
  if (!topic.trim()) return [];
  return viewPages(doc).filter((p) => teaches(p.item, topic));
}

/**
 * The pages to go over for a line of an exam's result: those teaching the topic, or for a result by outcome (decision
 * 0074) the pages that cover the outcome of that name.
 */
export function revisitPages(doc: Course, name: string): ViewPage[] {
  const byTopic = topicPages(doc, name);
  if (byTopic.length) return byTopic;
  const index = doc.details.outcomes.findIndex((o) => o.trim().toLowerCase() === name.trim().toLowerCase());
  if (index < 0) return [];
  return viewPages(doc).filter((p) => learnsFrom(p.item) && (p.item.covers ?? []).includes(index));
}

/**
 * Where a check's "Go over it" leads for one question: the first page that teaches the question's topic; else
 * the check's own Go over it page; else the nearest page before the check in its part. Null when there is none.
 */
export function goOverPage(doc: Course, checkId: string, topic: string): ViewPage | null {
  const pages = viewPages(doc);
  const byTopic = topicPages(doc, topic)[0];
  if (byTopic) return byTopic;
  const at = pages.findIndex((p) => p.item.id === checkId);
  const check = pages[at];
  if (!check) return null;
  if (check.item.kind === "check" && check.item.goOver) {
    const chosen = pages.find((p) => p.item.id === (check.item as { goOver?: string }).goOver);
    if (chosen) return chosen;
  }
  for (let i = at - 1; i >= 0; i--) {
    const p = pages[i] as ViewPage;
    if (p.module.id !== check.module.id) break;
    if (learnsFrom(p.item)) return p;
  }
  return null;
}

/** "You can now" at the end of a part: the part's own list, or else the course outcomes its items cover. */
export function canNow(doc: Course, m: Module): string[] {
  const own = (m.canNow ?? []).map((l) => l.trim()).filter(Boolean);
  if (own.length) return own;
  const covered = new Set(m.items.flatMap((i) => i.covers ?? []));
  return doc.details.outcomes.filter((o, i) => covered.has(i) && o.trim()).map((o) => o.trim());
}

/** A day: how long since the learner was last in the course before the carry-on screen shows. */
export const RESUME_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Whether opening the course shows "Carry on or start again" (docs/features/course-view.md, section 3): for Start
 * again, or when no page was asked for, there is a place, the course is not finished and the learner was last
 * there a day or more ago.
 */
export function showResume(opts: {
  again: boolean;
  askedFor: boolean;
  placeAt: Date | null;
  hasPlace: boolean;
  finished: boolean;
  now: Date;
}): boolean {
  if (opts.again) return true;
  if (opts.askedFor || opts.finished || !opts.hasPlace || !opts.placeAt) return false;
  return opts.now.getTime() - opts.placeAt.getTime() >= RESUME_AFTER_MS;
}

/** A topic's word on the result: all right is Strong, at least the pass mark Good, anything less Go over this. */
export function topicVerdict(right: number, total: number, passMark: number): "strong" | "good" | "revisit" {
  if (total > 0 && right === total) return "strong";
  return total > 0 && (right / total) * 100 >= passMark ? "good" : "revisit";
}

const TZ = "Europe/London";
const ukDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

/** "yesterday at 4:12 pm", "today at 9:05 am" or "on 3 November at 4:12 pm": when the learner was last there. */
export function lastHereText(at: Date, now: Date): string {
  const time = at
    .toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ })
    .replace(/\s/g, " ")
    .toLowerCase();
  const day = ukDate(at);
  if (day === ukDate(now)) return `today at ${time}`;
  if (day === ukDate(new Date(now.getTime() - 86_400_000))) return `yesterday at ${time}`;
  const sameYear = day.slice(0, 4) === ukDate(now).slice(0, 4);
  const date = at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: TZ,
  });
  return `on ${date} at ${time}`;
}

/** "your iPhone": the device from the browser's description of itself (`describeDevice`), or "" when unknown. */
export function deviceWords(described: string | null | undefined): string {
  const device = (described ?? "").split(",")[0]?.trim() ?? "";
  if (!device || device === "Other device" || device === "Linux") return "";
  return device === "Android" ? "your Android phone or tablet" : `your ${device}`;
}
// ---- The course home (docs/features/course-view.md, section 2) ----

/** A part as the course home lists it: its pages, its time, and where the learner is with it. */
export type AboutPart = {
  id: string;
  number: number;
  title: string;
  test: boolean;
  pages: number;
  videos: number;
  /** The kind of each thing in it, in order, to say what it holds ("2 pages and an exam"). */
  kinds: Item["kind"][];
  minutes: number | null;
  /** For the exam, how many questions it draws; null otherwise. */
  questions: number | null;
  state: "done" | "here" | "to-come";
  /** Whether it counts towards finishing (a practice check or an optional page does not). */
  counts: boolean;
  /** Where the learner is in it, when it is the part they are on. */
  at: { n: number; of: number } | null;
  /** The module's colour (decision 0078), when the designer gave it one: decoration only, never meaning. */
  colour?: Module["colour"];
};

/** The kinds a learner reads or watches through, which the course home calls pages. */
const PAGE_LIKE: ReadonlySet<Item["kind"]> = new Set([
  "page",
  "video",
  "document",
  "slides",
  "audio",
  "example",
]);

/** What a learner calls the things in a module: pages, or items once a test or an activity is among them. */
export const pageWord = (kinds: readonly Item["kind"][]) =>
  kinds.every((k) => PAGE_LIKE.has(k)) ? "page" : "item";

const NOUNS: Record<Item["kind"], [string, string]> = {
  page: ["page", "pages"],
  video: ["video", "videos"],
  document: ["document", "documents"],
  scorm: ["course package", "course packages"],
  check: ["knowledge check", "knowledge checks"],
  exam: ["exam", "exams"],
  example: ["worked example", "worked examples"],
  scenario: ["scenario", "scenarios"],
  slides: ["set of slides", "sets of slides"],
  audio: ["recording", "recordings"],
  evidence: ["evidence task", "evidence tasks"],
  live: ["live session", "live sessions"],
  form: ["feedback form", "feedback forms"],
};

/**
 * What a module holds, in words: "4 pages, one a video" while it is all pages and videos; otherwise each kind with
 * how many, "2 pages, 1 video and 1 exam", so a test is never called a page.
 */
export function holdsWords(kinds: readonly Item["kind"][]): string {
  const n = kinds.length;
  const videos = kinds.filter((k) => k === "video").length;
  if (kinds.every((k) => k === "page" || k === "video")) {
    const pages = `${n} ${n === 1 ? "page" : "pages"}`;
    if (!videos) return pages;
    return `${pages}, ${videos === 1 ? "one a video" : `${videos} of them videos`}`;
  }
  const order = [...new Set(kinds)];
  const parts = order.map((k) => {
    const c = kinds.filter((x) => x === k).length;
    return `${c} ${NOUNS[k][c === 1 ? 0 : 1]}`;
  });
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

/** "How you are assessed" on the course home: only what the course has, in plain words. */
export function assessedLines(doc: Course): [string, string][] {
  const items = doc.modules.flatMap((m) => m.items);
  const checks = items.filter((i) => i.kind === "check");
  const parts = viewParts(doc).filter((p) => !p.test);
  const out: [string, string][] = [];
  if (checks.length) {
    const onePerPart =
      parts.length > 1 && parts.every((p) => p.pages.filter((x) => x.item.kind === "check").length === 1);
    out.push([
      "Practice checks",
      `${onePerPart ? "One in each module" : checks.length === 1 ? "One" : `${checks.length}`}. They don't count.`,
    ]);
  }
  const exams = items.filter((i): i is Extract<Item, { kind: "exam" }> => i.kind === "exam");
  const final = exams.at(-1);
  if (final) {
    const n = final.plan.reduce((s, r) => s + r.count, 0);
    out.push([
      "Exam",
      n ? `${n} ${n === 1 ? "question" : "questions"}, drawn afresh each attempt` : final.title,
    ]);
    out.push(["Pass mark", `${Math.round(final.passMark * 10) / 10}%`]);
    out.push(["Attempts", final.attempts ? `Up to ${final.attempts}` : "As many as you need"]);
    out.push([
      "Time limit",
      final.timeLimitMinutes
        ? `${final.timeLimitMinutes} ${final.timeLimitMinutes === 1 ? "minute" : "minutes"}`
        : "None",
    ]);
    out.push([
      "Afterwards",
      final.feedback === "result"
        ? "Whether you passed"
        : final.feedback === "topics"
          ? "Your score and results by topic, with pages to go over"
          : final.feedback === "outcomes"
            ? "Your score and results by outcome, with pages to go over"
            : "Your score, results by topic and your answers",
    ]);
  }
  return out;
}

/** A practice question as the carry-on screen's "One question from last time": single choice or true or false. */
export function warmUpOf(q: Question): {
  text: string;
  options: { id: string; text: string; correct: boolean; feedback: string }[];
} | null {
  if (q.format === "single")
    return {
      text: q.text,
      options: q.options.map((o) => ({
        id: o.id,
        text: o.text,
        correct: o.correct,
        feedback: o.feedback || (o.correct ? q.feedbackRight : q.feedbackWrong),
      })),
    };
  if (q.format === "truefalse")
    return {
      text: q.text,
      options: [true, false].map((v) => ({
        id: String(v),
        text: v ? "True" : "False",
        correct: q.answer === v,
        feedback: q.answer === v ? q.feedbackRight : q.feedbackWrong,
      })),
    };
  return null;
}

/** What the course home shows from the course view: time, parts, assessment, the place and the progress marks. */
export function aboutView(
  doc: Course,
  o: {
    done: Readonly<Record<string, string>>;
    placeId: string | null;
    placeAt: Date | null;
    finished: boolean;
    begun: boolean;
    now: Date;
    /** Modules the needs check showed the learner knows (their plan). */
    known?: readonly string[];
    /** Items not open yet, from the course's rules. */
    locked?: (itemId: string) => boolean;
    /** What waits on someone (done-rule.ts, `waitingOn`). */
    waiting?: Readonly<Record<string, Waiting>>;
  },
) {
  // One layout for everything below: pages are compared by identity.
  const parts = viewParts(doc);
  const pages = parts.flatMap((p) => p.pages);
  const place = pages.find((p) => p.item.id === o.placeId) ?? null;
  const known = new Set(o.known ?? []);
  // Where the learner is: what is next for them, the page Continue opens and Home names (`nextPage`); with nothing
  // next while something waits on staff, that item, which Continue opens and the page says it waits on.
  const going = !o.finished && (o.begun || place);
  const next = going
    ? nextPage(doc, {
        done: o.done,
        known: o.known,
        placeId: o.placeId,
        locked: o.locked,
        waiting: o.waiting,
      })
    : null;
  const waits = going && !next ? waitingPage(doc, o) : null;
  const here = next ?? waits?.page ?? null;
  const at = here ? (pages.find((p) => p.item.id === here.item.id) ?? null) : null;
  const placeAtIndex = at ? pages.indexOf(at) : -1;
  // Done by the one rule (done-rule.ts): a practice check behind the learner is gone through, unless its module was
  // skipped as known; nothing else is done by being passed.
  const isDone = (p: ViewPage) =>
    shownDone(p, {
      done: o.done,
      behind: placeAtIndex > -1 && pages.indexOf(p) < placeAtIndex,
      known: [...known],
      finished: o.finished,
    });
  const times = itemTimes(doc);
  const minutes = courseTime(doc);
  // Time left: every page on the course's way through not yet done, by the same times as the course's.
  const left = o.finished ? 0 : timeLeft(times, parts, (p) => !isDone(p), [...known]);
  // A module is done when its required items are (done-rule.ts, moduleDone).
  const partDone = (part: ViewPart) => {
    const byItem = new Map(part.pages.map((p) => [p.item.id, p]));
    return moduleDone(
      part.pages.map((p) => p.item),
      (it) => isDone(byItem.get(it.id) as ViewPage),
    );
  };
  const lessons = parts.filter((p) => !p.test);
  const listing: "parts" | "pages" = lessons.length === 1 ? "pages" : "parts";
  const rows: AboutPart[] = [];
  for (const part of parts) {
    if (listing === "pages" && !part.test) {
      for (const p of part.pages) {
        const done = isDone(p);
        rows.push({
          id: p.item.id,
          number: p.n,
          title: p.item.title,
          test: false,
          pages: 1,
          videos: p.item.kind === "video" ? 1 : 0,
          kinds: [p.item.kind],
          minutes: times.get(p.item.id) ?? null,
          questions: p.item.kind === "exam" ? p.item.plan.reduce((s, r) => s + r.count, 0) || null : null,
          state: done ? "done" : p === at ? "here" : "to-come",
          counts: counts(p.item),
          at: null,
        });
      }
      continue;
    }
    const allDone = partDone(part);
    const here = at && part.pages.includes(at) ? at : null;
    const exam = part.test ? part.pages[0]?.item : undefined;
    const questions = exam?.kind === "exam" ? exam.plan.reduce((s, r) => s + r.count, 0) : 0;
    const partMinutes = pagesMinutes(times, part.pages);
    rows.push({
      id: part.module.id,
      number: part.number,
      title: part.test ? (exam?.title ?? part.module.title) : moduleName(part.number, part.module.title),
      test: part.test,
      pages: part.pages.length,
      videos: part.pages.filter((p) => p.item.kind === "video").length,
      kinds: part.pages.map((p) => p.item.kind),
      minutes: partMinutes > 0 ? partMinutes : null,
      questions: questions > 0 ? questions : null,
      state: allDone ? "done" : here ? "here" : "to-come",
      counts: true,
      at: !allDone && here ? { n: here.n, of: here.of } : null,
      ...(!part.test && part.module.colour ? { colour: part.module.colour } : {}),
    });
  }
  const strip = parts.map((part) => ({
    key: part.module.id,
    test: part.test,
    marks: part.pages.map((p) => (p === at ? "h" : isDone(p) ? "d" : "t") as "d" | "h" | "t"),
  }));
  const stripLabel = `Your progress. ${parts
    .map((part) => {
      const name = part.test ? "Exam" : `Module ${part.number}`;
      const here = at ? part.pages.indexOf(at) : -1;
      if (partDone(part))
        return here > -1 ? `${name} done, page ${here + 1} of ${part.pages.length}` : `${name} done`;
      if (here > -1) return `${name} in progress, page ${here + 1} of ${part.pages.length}`;
      return part.pages.some(isDone) ? `${name} in progress` : `${name} not started`;
    })
    .join(". ")}.`;
  // Progress is counted in lessons on every screen (decision 0081): what counts towards finishing, the exam
  // among them; practice checks and optional pages are not lessons.
  const lessonPages = pages.filter((p) => counts(p.item));
  return {
    minutes,
    /** Every item now has a time (`itemTimes`), so the course's time is never only "at least". */
    atLeast: false,
    minutesLeft: left > 0 ? left : null,
    progress: {
      done: lessonPages.filter(isDone).length,
      total: lessonPages.length,
      unit: "lesson" as "lesson" | "part",
    },
    /** How many parts the course has, not counting an exam: one for a course of one part. */
    partCount: listing === "pages" ? 1 : lessons.length,
    why: (doc.details.why ?? "").trim(),
    prerequisites: (doc.details.prerequisites ?? "").trim(),
    parts: rows,
    listing,
    assessed: assessedLines(doc),
    placeName: at ? placeName(at) : "",
    placeId: at?.item.id ?? null,
    /** With nothing next, what the course waits on staff for, in the words every screen gives it. */
    waitWords: waits ? waitWords(waits.waits, waits.page.item.title) : "",
    /** With a booked session still to come next, when to go to it, in the words every screen gives it. */
    goWords: goLine(next, o.waiting, o.now),
    lastHere: o.placeAt && place ? lastHereText(o.placeAt, o.now) : null,
    strip,
    stripLabel,
  };
}
export type AboutView = ReturnType<typeof aboutView>;

/**
 * What Learning, its drawer and panel, Home's carry-on panel and the Catalogue's cards say of a course: the same
 * parts, progress and worked-out time as its course home (docs/features/course-view.md, section 2).
 */
export type CourseFigures = {
  /** Modules done of the modules that count, or lessons for a course of one module. */
  partsDone: number;
  partsTotal: number;
  partsUnit: "part" | "lesson";
  /** How many parts it has, not counting an exam. */
  parts: number;
  /** The time worked out from the content (or the designer's length where pages cannot be timed). */
  minutes: number | null;
  atLeast: boolean;
  minutesLeft: number | null;
};

export function courseFigures(
  doc: Course,
  o: {
    done: Readonly<Record<string, string>>;
    placeId: string | null;
    finished: boolean;
    begun: boolean;
    known?: readonly string[];
    locked?: (itemId: string) => boolean;
    waiting?: Readonly<Record<string, Waiting>>;
  },
): CourseFigures {
  const v = aboutView(doc, { ...o, placeAt: null, now: new Date(0) });
  return {
    partsDone: v.progress.done,
    partsTotal: v.progress.total,
    partsUnit: v.progress.unit,
    parts: v.partCount,
    minutes: v.minutes,
    atLeast: v.atLeast,
    minutesLeft: o.finished ? 0 : v.minutesLeft,
  };
}
