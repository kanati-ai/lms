import * as z from "zod";

/**
 * Install statistics (decision 32, docs/statistics.md): once a week, a short report of counts and versions goes to
 * Kanati, on unless an administrator switches it off; "Share more" adds response times and error counts, off until
 * switched on. This file holds what the settings and the report may contain; it has no server code, so the
 * settings page can use it too.
 */

/** Where the report goes unless KANATI_STATISTICS_URL says otherwise. Kanati's own service, never a third party. */
export const STATISTICS_URL = "https://install.kanati.ai/site-report";

/** The install number: 32 random lowercase hexadecimal characters, or blank until the site first needs one. */
export const INSTALL_NUMBER = /^[0-9a-f]{32}$/;

export const statisticsSchema = z.object({
  /** The weekly report: on unless switched off. */
  on: z.boolean("Choose whether the site sends install statistics.").default(true),
  /** Response times and error counts added to it: off until switched on. */
  more: z.boolean("Choose whether the site shares more.").default(false),
  install: z
    .union([z.literal(""), z.string().regex(INSTALL_NUMBER, "Reset the install number to make a new one.")])
    .default(""),
  /** An administrator has seen these choices: the set-up step, and nothing is sent before it. */
  confirmed: z.boolean().default(false),
});
export type StatisticsSettings = z.infer<typeof statisticsSchema>;

export const defaultStatistics = (): StatisticsSettings => ({
  on: true,
  more: false,
  install: "",
  confirmed: false,
});

/** KANATI_STATISTICS=off (or false, no, 0) switches both levels off, for hosting nobody can click into. */
export const statisticsOffByHosting = (value: string | undefined) =>
  ["off", "false", "no", "0"].includes((value ?? "").trim().toLowerCase());

/** The change history's words for a change to these settings. */
export function describeStatisticsChange(before: StatisticsSettings, after: StatisticsSettings): string[] {
  const onOff = (v: boolean) => (v ? "on" : "off");
  const lines: string[] = [];
  if (before.on !== after.on) lines.push(`Install statistics: ${onOff(before.on)} → ${onOff(after.on)}`);
  if (before.more !== after.more) lines.push(`Share more: ${onOff(before.more)} → ${onOff(after.more)}`);
  if (before.install !== after.install)
    lines.push(before.install ? "Install number reset" : "Install number made");
  if (before.confirmed !== after.confirmed)
    lines.push(after.confirmed ? "Choices confirmed" : "Choices waiting to be confirmed");
  return lines.length ? lines : ["No visible change"];
}

// ---- What a report may hold ----

/** Sizes are sent as one of these bands, never as an exact count. */
export const BANDS = ["0", "1-99", "100-999", "1000-9999", "10000+"] as const;
export type Band = (typeof BANDS)[number];

export function band(n: number): Band {
  if (!(n > 0)) return "0";
  if (n < 100) return "1-99";
  if (n < 1000) return "100-999";
  if (n < 10_000) return "1000-9999";
  return "10000+";
}

/** A name in a report: letters, digits and . _ + - only, up to 60 characters. */
export const PLAIN_NAME = /^[a-z0-9][a-z0-9._+-]*$/i;
export const isPlainName = (s: string, most = 60) => PLAIN_NAME.test(s) && s.length <= most;

export type Hosting = "cloudflare" | "node" | "other";

export type SiteReport = {
  report: 1;
  install: string;
  version: string;
  hosting: Hosting;
  database: "postgres" | "other";
  learners: Band;
  courses: Band;
  groups: Band;
  features: string[];
  addons: { name: string; version: string }[];
  more?: { responseMs?: { p50: number; p95: number }; errors: Record<string, number> };
};

/**
 * Every field a report can carry, in plain words: shown on the Install statistics page and listed on the public
 * page (docs/statistics.md). A field added here must be added there, and named in the release notes.
 */
export const REPORT_FIELDS: { field: string; words: string; level: "weekly" | "more" }[] = [
  { field: "report", words: "Which form of report this is (always 1)", level: "weekly" },
  { field: "install", words: "This site's random install number, which you can reset", level: "weekly" },
  { field: "version", words: "The version of Kanati LMS the site runs", level: "weekly" },
  { field: "hosting", words: "The kind of hosting: Cloudflare, Node.js or other", level: "weekly" },
  { field: "database", words: "The kind of database: PostgreSQL or other", level: "weekly" },
  { field: "learners", words: "How many learners, as a band such as 100 to 999", level: "weekly" },
  { field: "courses", words: "How many courses, as a band", level: "weekly" },
  { field: "groups", words: "How many groups, as a band", level: "weekly" },
  { field: "features", words: "Which features are switched on, by name", level: "weekly" },
  { field: "addons", words: "The published add-ons switched on, with their versions", level: "weekly" },
  {
    field: "more.responseMs",
    words:
      "How quickly pages answered, in milliseconds: half within the first figure, 95 in 100 within the second",
    level: "more",
  },
  { field: "more.errors", words: "How many errors of each kind, counted, with no words", level: "more" },
];
