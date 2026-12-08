/**
 * How a person builds a course (docs/features/course-builder.md, section 2): by themselves, with the coach, or
 * with Claude. It is chosen once when a new course is first opened, remembered for each course, and changed at the
 * top of the builder's right panel. It is kept in one small cookie, so the server draws the builder the right way
 * round: an entry for each of the last courses chosen for, each the course's id without its dashes and one letter.
 * Anything in the cookie that is not such an entry is ignored (decision 0053).
 */

export type BuilderWay = "self" | "coach" | "claude";
export const WAY_COOKIE = "kanati-builder-way";
/** How many courses the cookie remembers: the oldest choice goes first. */
export const WAY_COURSES = 20;

const LETTER: Record<BuilderWay, string> = { self: "s", coach: "c", claude: "a" };
const FROM_LETTER: Record<string, BuilderWay> = { s: "self", c: "coach", a: "claude" };
const ENTRY = /^([0-9a-f]{32})([sca])$/;

const keyOf = (courseId: string) => courseId.replace(/-/g, "").toLowerCase();

/** The cookie's value as it is sent, read from a whole Cookie header. Empty when it is not there. */
export function wayCookieValue(cookieHeader: string): string {
  return new RegExp(`(?:^|;\\s*)${WAY_COOKIE}=([0-9a-z.]*)(?:;|$)`).exec(cookieHeader)?.[1] ?? "";
}

/** The way chosen for a course, or null when none has been chosen for it here. */
export function wayFor(value: string, courseId: string): BuilderWay | null {
  const key = keyOf(courseId);
  for (const entry of value.split(".")) {
    const m = ENTRY.exec(entry);
    if (m && m[1] === key) return FROM_LETTER[m[2] as string] ?? null;
  }
  return null;
}

/** The cookie's new value with this course's way in it: newest first, the oldest dropped past the limit. */
export function withWay(value: string, courseId: string, way: BuilderWay): string {
  const key = keyOf(courseId);
  const kept = value
    .split(".")
    .filter((e) => ENTRY.test(e) && !e.startsWith(key))
    .slice(0, WAY_COURSES - 1);
  return [`${key}${LETTER[way]}`, ...kept].join(".");
}
