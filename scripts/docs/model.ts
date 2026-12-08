import * as z from "zod";
import { TERM_KEYS } from "~/config/labels";

/**
 * The documentation map and the glossary-and-variables register (docs/features/documentation.md, decision 48).
 * One YAML file per feature in docs/map/ says, for each of the six levels of reader, which pages exist, which do
 * not apply and which are still to write, and where each page is published. docs/glossary.yaml holds every term.
 */

/** The six levels, in reading order. */
export const LEVELS = ["learners", "staff", "admins", "it", "integrators", "contributors"] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_NAMES: Record<Level, string> = {
  learners: "Learners",
  staff: "Staff",
  admins: "Administrators",
  it: "IT and security",
  integrators: "Integrators",
  contributors: "Contributors",
};

/** What each level holds, in a line. */
export const LEVEL_LINES: Record<Level, string> = {
  learners: "Quick answers and how-tos for people taking courses.",
  staff: "How-tos and explainers for group managers, course authors, reviewers and reporters.",
  admins: "Set-up guides, how-tos and reference for every setting.",
  it: "Install, hosting, updates, security, data protection and accessibility.",
  integrators: "The API reference, webhook events and sign-in set-up.",
  contributors: "Architecture, decisions, feature specifications and tests.",
};

/** The areas features are grouped into. The last five are the Integrations package (decision 42). */
export const AREAS = {
  "sign-in": "Signing in and accounts",
  people: "People and groups",
  courses: "Courses and the course builder",
  learning: "Taking courses",
  exams: "Exams and integrity",
  records: "Certificates and records",
  reports: "Reports",
  messages: "Notifications and email",
  help: "Help and support",
  settings: "Settings, branding and Labels",
  addons: "Add-ons and skins",
  install: "Install, hosting and updates",
  privacy: "Privacy, terms and data retention",
  ai: "AI and Claude",
  "learning-records": "Learning records",
  "organisation-sign-in": "Organisation sign-in",
  "sell-courses": "Sell courses",
  "let-other-systems-in": "Let other systems in",
  "tell-other-systems": "Tell other systems",
  "hosting-costs": "Hosting costs",
} as const;
export type Area = keyof typeof AREAS;
export const AREA_IDS = Object.keys(AREAS) as [Area, ...Area[]];

/** The areas that are the Integrations package: never public until the package is released. */
export const INTEGRATION_AREAS: readonly Area[] = [
  "organisation-sign-in",
  "sell-courses",
  "let-other-systems-in",
  "tell-other-systems",
  "hosting-costs",
];

/**
 * Where a page is published:
 *  - in-app: Help and Guides inside the LMS;
 *  - help-site: the public help area (kanati.ai/help), built by `npm run docs:site`;
 *  - api-reference: the API reference in the help site, made from docs/api/openapi.yaml;
 *  - github: the repository itself;
 *  - website: a page of the Kanati LMS website (kanati.ai).
 */
export const OUTPUTS = ["in-app", "help-site", "api-reference", "github", "website"] as const;
export type Output = (typeof OUTPUTS)[number];
export const OUTPUT_NAMES: Record<Output, string> = {
  "in-app": "Help in the LMS",
  "help-site": "Public help",
  "api-reference": "API reference",
  github: "GitHub",
  website: "Website",
};
/** Outputs anyone can read today. The repository is private until it is published. */
export const PUBLIC_OUTPUTS: readonly Output[] = ["help-site", "api-reference", "website"];

export const GUIDE_REF = /^(LRN|LED|AUT|REV|REP|ADM)-[A-Z]{3}-(QA|HT|EX|RF)-\d{2}$/;

const published = z.array(z.enum(OUTPUTS)).min(1, "Say where the page is published.");

/**
 * One page. Exactly one of:
 *  - guide: an in-app guide's reference (app/guides);
 *  - doc: a file in the repository, optionally with #heading (the heading's link name, as GitHub makes it);
 *  - api: an operationId or a webhook event in docs/api/openapi.yaml;
 *  - website: a page's path on the Kanati LMS website;
 *  - tests: a section letter of the test plan, or of a document beside it (the security and
 *    accessibility sections, LA to LG and WA to WC).
 */
export const pageSchema = z.union([
  z
    .object({ guide: z.string().regex(GUIDE_REF, "A guide reference such as ADM-PEO-HT-03."), published })
    .strict(),
  z
    .object({
      doc: z.string().regex(/^[\w./-]+\.(md|yaml|html)(#[\w-]+)?$/, "A file such as docs/install.md."),
      published,
    })
    .strict(),
  z.object({ api: z.string().regex(/^[\w.]+$/), published }).strict(),
  z.object({ website: z.string().regex(/^\/([\w-]+\/)*$/, "A path such as /install/."), published }).strict(),
  z
    .object({ tests: z.string().regex(/^[A-Z]{1,2}$/, "A test plan section such as CO."), published })
    .strict(),
]);
export type Page = z.infer<typeof pageSchema>;
export type PageKind = "guide" | "doc" | "api" | "website" | "tests";

export const pageKind = (p: Page): PageKind =>
  "guide" in p ? "guide" : "doc" in p ? "doc" : "api" in p ? "api" : "website" in p ? "website" : "tests";
export const pageTarget = (p: Page): string =>
  "guide" in p ? p.guide : "doc" in p ? p.doc : "api" in p ? p.api : "website" in p ? p.website : p.tests;

/** A level: does not apply, or the pages that exist, with a note of what is still needed when something is. */
export const levelSchema = z.union([
  z.literal("not-applicable"),
  z
    .object({
      pages: z.array(pageSchema).default([]),
      /** One line: what is needed and is not written yet. */
      gap: z.string().trim().min(1).max(240).optional(),
    })
    .strict()
    .refine((l) => l.pages.length > 0 || l.gap, "Give the pages, or the gap, or say not-applicable."),
]);
export type LevelEntry = z.infer<typeof levelSchema>;

/**
 * An administration screen and the guides its Help panel opens on; or the guide it still needs (gap); or why it
 * needs none of its own (none), such as a page an add-on adds, whose help comes with the add-on.
 */
export const screenSchema = z
  .object({
    path: z.string().regex(/^\/admin(\/[\w:-]+)*$/, "An administration address such as /admin/people."),
    guides: z.array(z.string().regex(GUIDE_REF)).min(1).optional(),
    gap: z.string().trim().min(1).max(240).optional(),
    none: z.string().trim().min(1).max(240).optional(),
  })
  .strict()
  .refine(
    (s) => [s.guides, s.gap, s.none].filter(Boolean).length === 1,
    "A screen has its guides, a gap or a reason it needs none: exactly one.",
  );

export const featureSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    name: z.string().min(1).max(80),
    area: z.enum(AREA_IDS),
    /** In the Integrations package (decision 42): kept out of everything public until it is released. */
    integrations: z.boolean().default(false),
    /** One line on what the feature is. */
    summary: z.string().min(1).max(300),
    /** The code it covers, as globs from the repository's root, so a change can be traced to its pages. */
    code: z.array(z.string().min(1)).min(1),
    screens: z.array(screenSchema).default([]),
    /**
     * The roadmap items this feature delivers, by their number on the roadmap (kept in a private folder, read only
     * when it is on the computer: scripts/docs/roadmap.ts). Every built item belongs to exactly one feature.
     */
    roadmap: z.array(z.number().int().positive()).default([]),
    levels: z
      .object(Object.fromEntries(LEVELS.map((l) => [l, levelSchema])) as Record<Level, typeof levelSchema>)
      .strict(),
  })
  .strict()
  .superRefine((f, ctx) => {
    const twice = f.roadmap.filter((id, i) => f.roadmap.indexOf(id) !== i);
    if (twice.length)
      ctx.addIssue({
        code: "custom",
        path: ["roadmap"],
        message: `Each roadmap item is listed once: ${[...new Set(twice)].join(", ")} more than once.`,
      });
    const inArea = INTEGRATION_AREAS.includes(f.area);
    if (inArea !== f.integrations)
      ctx.addIssue({
        code: "custom",
        path: ["integrations"],
        message: inArea
          ? "A feature in an integration area is in the Integrations package: set integrations: true."
          : "Only the four integration areas hold the Integrations package.",
      });
  });
export type Feature = z.output<typeof featureSchema>;

/** How a level stands, for the map page and the counts. */
export type LevelStatus = "done" | "gap" | "not-applicable" | "hidden";
export function levelStatus(f: Feature, level: Level): LevelStatus {
  if (f.integrations) return "hidden";
  const l = f.levels[level];
  if (l === "not-applicable") return "not-applicable";
  return l.gap ? "gap" : "done";
}
/** How a level stands without the hidden colour: what a gap count is made from. */
export function innerStatus(f: Feature, level: Level): Exclude<LevelStatus, "hidden"> {
  const l = f.levels[level];
  if (l === "not-applicable") return "not-applicable";
  return l.gap ? "gap" : "done";
}
export const pagesOf = (f: Feature, level: Level): Page[] => {
  const l = f.levels[level];
  return l === "not-applicable" ? [] : l.pages;
};

/** The glossary-and-variables register. */
export const termSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    /** The word or words on screen. */
    plain: z.string().min(1).max(80),
    /** The known technical term, or null when the plain name is the term. */
    technical: z.string().min(1).max(120).nullable(),
    meaning: z.string().min(1).max(300),
    /** An organisation may change the word (Settings, Labels): which Labels key, and who may change it. */
    variable: z
      .object({ key: z.enum(TERM_KEYS), changedBy: z.string().min(1).max(160) })
      .strict()
      .nullable(),
    /** Words that must not be used for it, matched as whole phrases in screen text and guides. */
    avoid: z.array(z.string().min(2).max(60)).default([]),
    /** Part of the Integrations package: kept out of public outputs until it is released. */
    integrations: z.boolean().default(false),
    /**
     * For a term in the Integrations package: the words that would give it away on a public page, when its plain
     * name or technical term is an everyday word (Key, Connection). Without it, the plain name and the technical
     * term are used.
     */
    reveals: z.array(z.string().min(2).max(60)).min(1).optional(),
    /** Where it appears: screen addresses (from /), or files in the repository. */
    appears: z.array(z.string().min(1)).min(1),
  })
  .strict()
  .refine((t) => !t.reveals || t.integrations, {
    path: ["reveals"],
    message: "Only a term in the Integrations package has words that reveal it.",
  });
export type Term = z.output<typeof termSchema>;

/** The words that would give an Integrations package term away on a public page. */
export const revealingWords = (t: Term) => t.reveals ?? [t.plain, ...(t.technical ? [t.technical] : [])];
export const glossarySchema = z.object({ terms: z.array(termSchema).min(1) }).strict();
