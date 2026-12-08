import * as z from "zod";
import { HELP_PLACES } from "~/config/help";

/**
 * The guide format (docs/features/training-and-guides.md, section 2). Each guide is one file in app/guides/.
 * A how-to's steps carry the words the reader sees and what a person does on the page, so the same steps
 * are carried out by a browser at every change (tests-screens/guides.spec.ts) and pictured as they run.
 */

export const READERS = ["learner", "lead", "author", "reviewer", "reporter", "admin"] as const;
export const READER_LABELS: Record<(typeof READERS)[number], string> = {
  learner: "Learners",
  lead: "Group leads",
  author: "Course authors",
  reviewer: "Expert reviewers",
  reporter: "Reporters",
  admin: "Administrators",
};

export const AREAS = {
  start: "Getting started",
  learning: "Learning",
  courses: "Courses and content",
  exams: "Exams and integrity",
  reviews: "Reviews",
  people: "People and groups",
  reports: "Reports and records",
  messages: "Messages and notifications",
  help: "Help and support",
  settings: "Settings and branding",
  security: "Security and privacy",
  install: "Installing and hosting",
  ai: "AI",
} as const;
export type Area = keyof typeof AREAS;

export const KINDS = {
  answer: "Quick answer",
  howto: "How-to",
  explainer: "Explainer",
  reference: "Reference",
} as const;

const target = z.object({
  role: z.enum(["link", "button", "heading", "tab", "checkbox", "switch", "radio", "region", "dialog"]),
  name: z.string().min(1),
});

/** What a person does in one step. Names are exactly as on screen. */
const action = z.union([
  z.object({ go: z.string().startsWith("/") }),
  z.object({ click: target }),
  z.object({ fill: z.object({ label: z.string(), value: z.string() }) }),
  z.object({ check: z.object({ label: z.string() }) }),
  z.object({ choose: z.object({ label: z.string(), option: z.string() }) }),
  z.object({ upload: z.object({ label: z.string(), file: z.string() }) }),
]);

const step = z.object({
  say: z.string().min(1),
  /** The part of the page the step happens in, when a page has several (for example a settings section). */
  within: z.object({ role: z.enum(["region", "dialog", "form"]), name: z.string().min(1) }).optional(),
  do: z.array(action).default([]),
  /** What should then be on the page; the check fails if it is not. */
  see: z.union([target, z.object({ text: z.string().min(1) })]).optional(),
  /** A picture of the page after this step, with its description. */
  shot: z.string().optional(),
});

const REF = /^(LRN|LED|AUT|REV|REP|ADM)-[A-Z]{3}-(QA|HT|EX|RF)-\d{2}$/;

export const guideSchema = z
  .object({
    id: z.string().regex(REF, "A reference such as ADM-PEO-HT-03."),
    title: z.string().min(1).max(120),
    reader: z.enum(READERS),
    area: z.enum(Object.keys(AREAS) as [Area, ...Area[]]),
    kind: z.enum(["answer", "howto", "explainer", "reference"]),
    places: z.array(z.enum(HELP_PLACES)).default([]),
    /** One or two sentences: the whole of a quick answer, or what a how-to achieves. */
    summary: z.string().min(1).max(600),
    paragraphs: z.array(z.string()).default([]),
    steps: z.array(step).default([]),
    /**
     * For the check: the sample account a how-to is carried out as: a learner, an administrator (who can also do a
     * course author's work), a group lead who manages their group, or an expert reviewer.
     */
    as: z.enum(["learner", "admin", "lead", "reviewer"]).default("learner"),
  })
  .superRefine((g, ctx) => {
    if (g.kind === "howto" && g.steps.length === 0)
      ctx.addIssue({ code: "custom", path: ["steps"], message: "A how-to needs steps." });
    if (g.kind === "howto" && g.steps.some((s) => s.do.length === 0 && !s.see))
      ctx.addIssue({
        code: "custom",
        path: ["steps"],
        message: "Every how-to step needs an action or something to see.",
      });
    const readerCode = {
      learner: "LRN",
      lead: "LED",
      author: "AUT",
      reviewer: "REV",
      reporter: "REP",
      admin: "ADM",
    }[g.reader];
    if (!g.id.startsWith(readerCode))
      ctx.addIssue({ code: "custom", path: ["id"], message: `A ${g.reader} guide starts ${readerCode}.` });
    const kindCode = { answer: "QA", howto: "HT", explainer: "EX", reference: "RF" }[g.kind];
    if (g.id.split("-")[2] !== kindCode)
      ctx.addIssue({
        code: "custom",
        path: ["id"],
        message: `A ${g.kind} has ${kindCode} in its reference.`,
      });
  });

export type GuideInput = z.input<typeof guideSchema>;
export type Guide = z.output<typeof guideSchema>;

/**
 * Everything in a guide that search looks through: its title and summary, and what is nested inside it
 * (its paragraphs, and each step's words), lower case and without the bold marks.
 */
export const guideSearchText = (g: Pick<Guide, "title" | "summary" | "paragraphs" | "steps">) =>
  [g.title, g.summary, ...g.paragraphs, ...g.steps.map((s) => s.say)]
    .join(" ")
    .replace(/\*\*/g, "")
    .toLocaleLowerCase("en-GB");

/** Where a step's picture is served from. */
export const shotPath = (id: string, n: number) => `/guide-pictures/${id}-${n}.jpg`;

/** Which readers someone is, from what they can do. */
export function readersFor(permissions: readonly string[]): (typeof READERS)[number][] {
  const out: (typeof READERS)[number][] = ["learner"];
  if (permissions.includes("courses.manage")) out.push("author");
  if (permissions.includes("courses.review")) out.push("reviewer");
  const admin = permissions.includes("settings.manage") || permissions.includes("people.manage");
  // Someone who may see reports without administering the site gets the reporters' guides; an administrator has
  // the reports guides already, among the administrators'.
  if (permissions.includes("reports.view") && !admin) out.push("reporter");
  if (admin) out.push("admin");
  return out;
}
