/**
 * The add-on description file, addon.json (docs/add-ons/description-file.md, decision 27): what an add-on or skin
 * is, what it adds and where, the access it needs, and any data it sends off the site. Every add-on's file is checked
 * against this before the site will build it in or anyone can switch it on.
 */
import { z } from "zod";
import type { Permission } from "./permissions.ts";

/** The places an add-on can add to. Each is provided by the product and kept working across versions. */
export const PLACES = [
  "page.admin",
  "page.learner",
  "dashboard.panel",
  "report",
  "course.block",
  "course.look",
  "record.action",
  "email",
  "event",
  "settings",
] as const;
export type Place = (typeof PLACES)[number];

/** What each place adds, in words, for the Add-ons pages. */
export const placeLabels: Record<Place, string> = {
  "page.admin": "A page in administration",
  "page.learner": "A page for learners",
  "dashboard.panel": "A dashboard panel",
  report: "A report",
  "course.block": "A course block",
  "course.look": "Something in the course builder's Look stage",
  "record.action": "A button on learners' Record",
  email: "An email",
  event: "Something it does when an event happens",
  settings: "Its own settings",
};

/** The places an add-on can have more than one of, each with its own `key`; one may go without a key. */
export const MANY_PLACES = ["page.admin", "page.learner", "dashboard.panel", "record.action"] as const;
/** The places that always name a `key`: it is how the course, the settings or the address find that part again. */
export const KEYED_PLACES = ["report", "course.block", "course.look", "email"] as const;
/** The places drawn by the add-on's own screens, so it must name its screens file. */
const NEEDS_SCREENS = [
  "page.admin",
  "page.learner",
  "dashboard.panel",
  "course.block",
  "course.look",
] as const;
/** What a part's key may be: lower case letters, digits and hyphens, starting with a letter. */
export const PART_KEY = /^[a-z][a-z0-9-]{0,39}$/;

/**
 * The headings of the administration menu an add-on's page can sit under, and what a person must be able to do to
 * see it there: the same as the product's own pages under that heading.
 */
export const ADMIN_SECTIONS = {
  People: "people.manage",
  Courses: "courses.manage",
  Reports: "reports.view",
  Messages: "settings.manage",
  Settings: "settings.manage",
  Records: "audit.view",
} as const satisfies Record<string, Permission>;
export type AdminSection = keyof typeof ADMIN_SECTIONS;
const SECTION_NAMES = Object.keys(ADMIN_SECTIONS) as [AdminSection, ...AdminSection[]];

/** The access an add-on can ask for. It is handed nothing else. */
export const ACCESS = [
  "people.names",
  "people.contact",
  "groups.read",
  "courses.read",
  "enrolments.read",
  "enrolments.write",
  "completions.read",
  "results.read",
  "certificates.read",
  "email.send",
  "storage.own",
] as const;
export type Access = (typeof ACCESS)[number];

export const accessLabels: Record<Access, string> = {
  "people.names": "See people's names and user types",
  "people.contact": "See people's email addresses and profile fields",
  "groups.read": "See groups and who is in them",
  "courses.read": "See courses and their content",
  "enrolments.read": "See who is enrolled on what, with due dates and progress",
  "enrolments.write": "Enrol people and change due dates",
  "completions.read": "See who has finished what, and when",
  "results.read": "See test results and results by topic",
  "certificates.read": "See certificates",
  "email.send": "Send its own emails through the site's email queue",
  "storage.own": "Keep its own records and files, which no other add-on can reach",
};

/** The events an add-on can act on. */
export const EVENTS = [
  "course.completed",
  "certificate.issued",
  "enrolment.created",
  "person.added",
  "exam.submitted",
] as const;
export type AddonEvent = (typeof EVENTS)[number];

const version = z.string().regex(/^\d+\.\d+\.\d+$/, "Give a version as three numbers, such as 1.0.0.");
const RANGE = /^((>=|<=|>|<|=)?\d+\.\d+\.\d+)(\s+(>=|<=|>|<|=)?\d+\.\d+\.\d+)*$/;
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Give a colour code such as #1D6B4C.");
const font = z.union([
  z.enum(["system", "serif", "rounded"]),
  z
    .string()
    .regex(/^[\w-]+\.woff2$/, "Give system, serif or rounded, or a .woff2 file in the skin's folder."),
]);
const palette = z.strictObject({ ground: colour, card: colour, ink: colour, muted: colour, line: colour });

export const skinSchema = z.strictObject({
  light: palette,
  dark: palette,
  panels: z.enum(["glass", "solid"]),
  corners: z.enum(["round", "soft", "square"]),
  shadows: z.enum(["soft", "flat"]),
  headings: font,
  text: font,
});
export type Skin = z.infer<typeof skinSchema>;

const settingSchema = z.strictObject({
  key: z
    .string()
    .regex(/^[a-z][a-zA-Z0-9]*$/, "Give each setting a key of letters and digits, starting lower case."),
  label: z.string().min(1).max(80),
  type: z.enum(["text", "number", "on-off", "choice", "web-address"]),
  default: z.union([z.string(), z.number(), z.boolean()]),
  options: z.array(z.string().min(1)).optional(),
});

const base = {
  id: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/,
      "Give the id as the author's catalogue name and the add-on's name, joined by /, in lower case letters, digits and hyphens.",
    ),
  name: z.string().trim().min(1).max(40, "Keep the name to 40 characters."),
  version,
  summary: z.string().trim().min(1).max(160, "Keep the summary to 160 characters."),
  author: z.strictObject({ name: z.string().trim().min(1), url: z.url().optional() }),
  licence: z.enum(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC"], {
    error: "Use one of the accepted licences: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause or ISC.",
  }),
  source: z.url().optional(),
  worksWith: z
    .string()
    .trim()
    .regex(RANGE, "Give the product versions it works with as a range, such as >=0.6.0 <0.8.0."),
};

const addonSchema = z.strictObject({
  ...base,
  kind: z.literal("add-on"),
  adds: z
    .array(
      z.strictObject({
        place: z.enum(PLACES, { error: `Use one of the places: ${PLACES.join(", ")}.` }),
        label: z.string().trim().min(1).max(60),
        /** Which event, for the event place. */
        event: z.enum(EVENTS).optional(),
        /**
         * Which of its parts this is, when it adds more than one of a place, and always for a report, a course
         * block, a course look and an email (docs/add-ons/description-file.md).
         */
        key: z
          .string()
          .regex(PART_KEY, "Give a key of lower case letters, digits and hyphens, starting with a letter.")
          .optional(),
        /** Which heading of the administration menu the page's item goes under, for page.admin (Settings if left out). */
        section: z
          .enum(SECTION_NAMES, { error: `Use one of the menu's headings: ${SECTION_NAMES.join(", ")}.` })
          .optional(),
      }),
    )
    .min(1, "Specify at least one place."),
  needs: z
    .array(z.enum(ACCESS, { error: `Ask only for access from the list: ${ACCESS.join(", ")}.` }))
    .default([]),
  sends: z
    .array(
      z.strictObject({
        to: z.string().trim().min(1),
        /** The web address it contacts, the only one it may reach for this entry. */
        address: z.url({ protocol: /^https$/, error: "Give the address it contacts, starting https://." }),
        what: z.string().trim().min(1),
        when: z.string().trim().min(1),
      }),
    )
    .default([]),
  settings: z.array(settingSchema).default([]),
  entry: z.string().regex(/^[\w./-]+\.(ts|tsx|js)$/, "Give the file the site loads, such as src/index.ts."),
  /** The file holding the screens it draws (its pages and its dashboard panel), which also runs in the browser. */
  screens: z
    .string()
    .regex(/^[\w./-]+\.(tsx|jsx|ts|js)$/, "Give the file holding its screens, such as src/screens.tsx.")
    .optional(),
});

export const skinFileSchema = z.strictObject({ ...base, kind: z.literal("skin"), skin: skinSchema });

export const descriptionSchema = z.discriminatedUnion("kind", [addonSchema, skinFileSchema], {
  error: 'Specify "kind": "add-on" or "kind": "skin".',
});
export type Description = z.infer<typeof descriptionSchema>;
export type AddonDescription = z.infer<typeof addonSchema>;

/** Checks a description file. Each fault is named by its field, so the author knows what to change. */
export function checkDescription(
  json: unknown,
): { ok: true; value: Description } | { ok: false; errors: { field: string; message: string }[] } {
  const r = descriptionSchema.safeParse(json);
  if (r.success) {
    const v = r.data;
    const errors: { field: string; message: string }[] = [];
    if (v.kind === "add-on") {
      v.adds.forEach((a, i) => {
        if (a.place === "event" && !a.event)
          errors.push({ field: `adds.${i}.event`, message: `Specify an event: ${EVENTS.join(", ")}.` });
      });
      if (v.adds.some((a) => a.place === "email") && !v.needs.includes("email.send"))
        errors.push({ field: "needs", message: "An add-on that adds an email must ask for email.send." });
      v.adds.forEach((a, i) => {
        const keyed = (KEYED_PLACES as readonly Place[]).includes(a.place);
        const many = (MANY_PLACES as readonly Place[]).includes(a.place);
        if (keyed && !a.key)
          errors.push({
            field: `adds.${i}.key`,
            message: `Give the ${a.place} a key, so the site can find it again.`,
          });
        if (a.key && !keyed && !many)
          errors.push({ field: `adds.${i}.key`, message: `A ${a.place} has no key.` });
      });
      for (const place of [...MANY_PLACES, ...KEYED_PLACES]) {
        const keys = new Set<string>();
        let unkeyed = 0;
        v.adds.forEach((a, i) => {
          if (a.place !== place) return;
          if (!a.key) {
            unkeyed += 1;
            if (unkeyed > 1)
              errors.push({
                field: `adds.${i}.key`,
                message: `It adds more than one ${place}: give each a key of its own.`,
              });
            return;
          }
          if (keys.has(a.key))
            errors.push({
              field: `adds.${i}.key`,
              message: `Two of its ${place} parts share the key ${a.key}.`,
            });
          keys.add(a.key);
        });
      }
      const events = new Set<string>();
      v.adds.forEach((a, i) => {
        if (a.place !== "event" || !a.event) return;
        if (events.has(a.event))
          errors.push({
            field: `adds.${i}.event`,
            message: `It already acts on ${a.event}; list each event once.`,
          });
        events.add(a.event);
      });
      if (v.adds.some((a) => (NEEDS_SCREENS as readonly Place[]).includes(a.place)) && !v.screens)
        errors.push({
          field: "screens",
          message:
            "An add-on that adds a page, a dashboard panel, a course block or something in the Look stage must name the file holding its screens.",
        });
      if (v.screens && v.screens === v.entry)
        errors.push({
          field: "screens",
          message: "Keep its screens in a different file from its entry file.",
        });
      if (v.sends.length > 0 && new Set(v.sends.map((x) => x.address)).size < v.sends.length)
        errors.push({ field: "sends", message: "List each address once." });
      const keys = new Set<string>();
      v.settings.forEach((x, i) => {
        if (keys.has(x.key))
          errors.push({ field: `settings.${i}.key`, message: `Two settings share the key ${x.key}.` });
        keys.add(x.key);
        const problem = settingProblem(x, x.default);
        if (problem) errors.push({ field: `settings.${i}.default`, message: problem });
        if (x.type === "choice" && !x.options?.length)
          errors.push({ field: `settings.${i}.options`, message: "Give the options to choose from." });
      });
    }
    return errors.length ? { ok: false, errors } : { ok: true, value: v };
  }
  return {
    ok: false,
    errors: r.error.issues.map((i) => ({
      field: i.path.join(".") || "(the file)",
      message:
        i.code === "unrecognized_keys"
          ? `Not a field of addon.json: ${(i as { keys: string[] }).keys.join(", ")}.`
          : i.message,
    })),
  };
}

// ---- An add-on's own settings ----

export type AddonSetting = AddonDescription["settings"][number];
export type SettingValue = string | number | boolean;

/** Why a value cannot be kept for a setting, or an empty string when it can. */
export function settingProblem(setting: AddonSetting, value: unknown): string {
  switch (setting.type) {
    case "on-off":
      return typeof value === "boolean" ? "" : `${setting.label}: choose on or off.`;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? "" : `${setting.label}: enter a number.`;
    case "choice":
      return typeof value === "string" && (setting.options ?? []).includes(value)
        ? ""
        : `${setting.label}: choose one of the options.`;
    case "web-address":
      if (typeof value !== "string") return `${setting.label}: enter a web address.`;
      if (value === "") return "";
      return /^https:\/\/[^\s]+$/.test(value) && URL.canParse(value)
        ? ""
        : `${setting.label}: enter a web address starting https://.`;
    default:
      return typeof value === "string" && value.length <= 2000
        ? ""
        : `${setting.label}: enter text of up to 2,000 characters.`;
  }
}

/** An add-on's settings as it is handed them: each stored value that still fits, and the default for the rest. */
export function settingValues(
  description: Pick<AddonDescription, "settings">,
  stored: Record<string, unknown> | undefined,
): Record<string, SettingValue> {
  const values: Record<string, SettingValue> = {};
  for (const s of description.settings) {
    const kept = stored?.[s.key];
    values[s.key] = kept !== undefined && !settingProblem(s, kept) ? (kept as SettingValue) : s.default;
  }
  return values;
}

// ---- The add-ons section of the site's settings ----

const ADDON_ID = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;

/**
 * Which add-ons are switched on, and each add-on's own settings (docs/features/add-ons.md). An add-on is off until
 * it is listed here, and one listed here does nothing unless it is built into the site and works with the version
 * the site runs.
 */
/** What an administrator has set for one of an add-on's emails in Notifications: on or off, and its wording. */
const addonEmailSchema = z.strictObject({
  on: z.boolean().optional(),
  subject: z
    .string()
    .trim()
    .min(1, "Enter a subject.")
    .max(150, "Keep the subject under 150 characters.")
    .optional(),
  body: z
    .string()
    .trim()
    .min(1, "Enter the email's text.")
    .max(5000, "Keep the text under 5,000 characters.")
    .optional(),
});
export type AddonEmailSetting = z.infer<typeof addonEmailSchema>;

export const addonsSettingsSchema = z.object({
  on: z
    .array(z.string().regex(ADDON_ID, "Give each add-on by its id."))
    .max(200)
    .default([])
    .transform((list) => [...new Set(list)].sort()),
  settings: z
    .record(
      z.string().regex(ADDON_ID, "Give each add-on by its id."),
      z.record(
        z.string().regex(/^[a-z][a-zA-Z0-9]*$/),
        z.union([z.string().max(2000, "Keep each setting to 2,000 characters."), z.number(), z.boolean()]),
      ),
    )
    .default({})
    // Always in the same order, so two copies of the same settings compare as equal.
    .transform((all) =>
      Object.fromEntries(
        Object.keys(all)
          .sort()
          .map((id) => {
            const own = all[id] ?? {};
            return [
              id,
              Object.fromEntries(
                Object.keys(own)
                  .sort()
                  .map((k) => [k, own[k] as SettingValue]),
              ),
            ];
          }),
      ),
    ),
  /**
   * Each add-on's emails (the `email` place) by add-on and key, where an administrator has switched one off or
   * changed its wording. An email not listed here is on, in the add-on's own wording.
   */
  emails: z
    .record(
      z.string().regex(ADDON_ID, "Give each add-on by its id."),
      z.record(z.string().regex(PART_KEY), addonEmailSchema),
    )
    .default({})
    // Always in the same order, and nothing kept for an email left as it was.
    .transform((all) => {
      const out: Record<string, Record<string, AddonEmailSetting>> = {};
      for (const id of Object.keys(all).sort()) {
        const own = all[id] ?? {};
        const kept: Record<string, AddonEmailSetting> = {};
        for (const k of Object.keys(own).sort()) {
          const e = own[k] as AddonEmailSetting;
          const tidy: AddonEmailSetting = {};
          if (e.on !== undefined) tidy.on = e.on;
          if (e.subject !== undefined) tidy.subject = e.subject;
          if (e.body !== undefined) tidy.body = e.body;
          if (Object.keys(tidy).length) kept[k] = tidy;
        }
        if (Object.keys(kept).length) out[id] = kept;
      }
      return out;
    }),
});
export type AddonsSettings = z.infer<typeof addonsSettingsSchema>;
export const defaultAddons = (): AddonsSettings => ({ on: [], settings: {}, emails: {} });

/** The words the change history uses for an add-on: its name, and the label and standard value of each setting. */
export type AddonWords = (id: string) =>
  | {
      name: string;
      labels: Record<string, string>;
      defaults: Record<string, SettingValue>;
      /** The label of each of its emails, by key. */
      emails?: Record<string, string>;
    }
  | undefined;

const shown = (v: unknown) =>
  v === true ? "on" : v === false ? "off" : v === undefined || v === "" ? "(blank)" : String(v);

/** A change to the add-ons section, in plain lines, for the change history. */
export function describeAddonsChange(
  before: Partial<AddonsSettings>,
  after: Partial<AddonsSettings>,
  words: AddonWords = () => undefined,
): string[] {
  const name = (id: string) => words(id)?.name ?? id;
  const was = new Set(before.on ?? []);
  const now = new Set(after.on ?? []);
  const lines: string[] = [];
  for (const id of now) if (!was.has(id)) lines.push(`Switched on ${name(id)}`);
  for (const id of was) if (!now.has(id)) lines.push(`Switched off ${name(id)}`);
  const ids = new Set([...Object.keys(before.settings ?? {}), ...Object.keys(after.settings ?? {})]);
  for (const id of ids) {
    // A setting never saved holds its standard value, so that is what it changed from or to.
    const standard = words(id)?.defaults ?? {};
    const b = { ...standard, ...before.settings?.[id] };
    const a = { ...standard, ...after.settings?.[id] };
    for (const key of new Set([...Object.keys(b), ...Object.keys(a)]))
      if (b[key] !== a[key])
        lines.push(`${name(id)}: ${words(id)?.labels[key] ?? key}: ${shown(b[key])} → ${shown(a[key])}`);
  }
  const mailIds = new Set([...Object.keys(before.emails ?? {}), ...Object.keys(after.emails ?? {})]);
  for (const id of mailIds) {
    const b = before.emails?.[id] ?? {};
    const a = after.emails?.[id] ?? {};
    for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
      const label = `${name(id)}: the email ${words(id)?.emails?.[key] ?? key}`;
      const was = b[key] ?? {};
      const now = a[key] ?? {};
      if ((was.on ?? true) !== (now.on ?? true))
        lines.push(`${label}: Sent ${shown(was.on ?? true)} → ${shown(now.on ?? true)}`);
      if (was.subject !== now.subject) lines.push(`${label}: subject changed`);
      if (was.body !== now.body) lines.push(`${label}: message changed`);
    }
  }
  return lines;
}
