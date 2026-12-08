import { z } from "zod";
import {
  type CourseScheme,
  OWN_SCHEME_NAME,
  READY_SCHEMES,
  SITE_SCHEME_NAME,
  sameScheme,
  schemeProblem,
} from "./course-look";

/**
 * The colour schemes an organisation has saved for all its courses (docs/features/course-builder.md, section 34;
 * decision 0089): each a name and two colours, offered in every course's Course look beside the ready-made ones.
 * Kept in the configuration model, so saving and removing one is in Change history with undo. Anyone who can build
 * courses saves and removes them. A course that uses one keeps its two colours, so removing a scheme from the list
 * changes no course.
 */

export const SAVED_SCHEMES_MOST = 24;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colours are written #rrggbb.");
const key = (name: string) => name.trim().toLowerCase();

export const courseLooksSchema = z.object({
  schemes: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Give the scheme a name.").max(40),
        main: hex,
        heading: hex,
      }),
    )
    .max(SAVED_SCHEMES_MOST, `At most ${SAVED_SCHEMES_MOST} saved schemes.`)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((s, i) => {
        if (seen.has(key(s.name)))
          ctx.addIssue({
            code: "custom",
            path: [i, "name"],
            message: `There is already a scheme called ${s.name}.`,
          });
        seen.add(key(s.name));
        const problem = schemeProblem(s);
        if (problem) ctx.addIssue({ code: "custom", path: [i, "main"], message: problem });
      });
    }),
});
export type CourseLooks = z.infer<typeof courseLooksSchema>;

export const defaultCourseLooks = (): CourseLooks => ({ schemes: [] });
export const courseLooksLabels = { schemes: "Saved colour schemes" } as const;

/** The names a saved scheme cannot take: the ready-made ones and the two fixed choices. */
const TAKEN = new Set([
  ...READY_SCHEMES.map((s) => key(s.name)),
  key(SITE_SCHEME_NAME),
  key(OWN_SCHEME_NAME),
]);

/**
 * Why a scheme cannot be saved under a name, in a sentence, or "" when it can. Saving under the name of a scheme
 * already saved replaces that scheme's colours, so that is allowed.
 */
export function saveProblem(scheme: CourseScheme, saved: readonly CourseScheme[]): string {
  const name = scheme.name.trim();
  if (!name) return "Give the scheme a name.";
  if (name.length > 40) return "Use a name of 40 characters or fewer.";
  if (TAKEN.has(key(name))) return `${name} is the name of a scheme already offered. Choose another name.`;
  const problem = schemeProblem(scheme);
  if (problem) return problem;
  if (!saved.some((s) => key(s.name) === key(name)) && saved.length >= SAVED_SCHEMES_MOST)
    return `There are already ${SAVED_SCHEMES_MOST} saved schemes. Remove one first.`;
  return "";
}

/** The list with a scheme saved: a new one last, one of the same name replaced where it is. */
export function withSaved(saved: readonly CourseScheme[], scheme: CourseScheme): CourseScheme[] {
  const next = {
    name: scheme.name.trim(),
    main: scheme.main.toLowerCase(),
    heading: scheme.heading.toLowerCase(),
  };
  return saved.some((s) => key(s.name) === key(next.name))
    ? saved.map((s) => (key(s.name) === key(next.name) ? next : s))
    : [...saved, next];
}

export const withoutSaved = (saved: readonly CourseScheme[], name: string): CourseScheme[] =>
  saved.filter((s) => key(s.name) !== key(name));

/** A change to the saved schemes, in sentences, for Change history. */
export function describeCourseLooksChange(before: CourseLooks, after: CourseLooks): string[] {
  const lines: string[] = [];
  for (const s of after.schemes) {
    const was = before.schemes.find((b) => key(b.name) === key(s.name));
    if (!was) lines.push(`Colour scheme “${s.name}” was saved for every course.`);
    else if (!sameScheme(was, s)) lines.push(`Colour scheme “${s.name}” was given new colours.`);
  }
  for (const b of before.schemes)
    if (!after.schemes.some((s) => key(s.name) === key(b.name)))
      lines.push(
        `Colour scheme “${b.name}” was removed from the saved schemes. Courses that use it keep its colours.`,
      );
  return lines;
}
