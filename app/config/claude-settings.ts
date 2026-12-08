import { STANDARD, type TermKey } from "./labels";
import { fieldLabels, type SettingKey, sectionLabels } from "./model";
import { clock, type EmailKey, emailInfo } from "./notifications";
import type { Permission } from "./permissions";
import { canonicalJson, sectionHash } from "./section-hash";
import { chosenSkin, type SkinSettings } from "./skins";

export { canonicalJson, sectionHash };

/**
 * Which settings Claude may prepare changes to, and how the "Check before saving" page shows them in full
 * (docs/features/admin-assistant.md, section 6; decision 40).
 */

/**
 * The sections Claude may prepare changes to, each with the permission its own page needs. Claude acts for the
 * person, so it can prepare a change only where that person could make it on the page themselves.
 */
export const CLAUDE_SECTIONS = {
  site: "settings.manage",
  branding: "settings.manage",
  welcome: "settings.manage",
  emailLook: "settings.manage",
  certificateLook: "settings.manage",
  welcomeEmail: "people.manage",
  leadWelcomeEmail: "groups.manage",
  groupManagers: "groups.manage",
  notifications: "settings.manage",
  emailLimit: "settings.manage",
  fileStorage: "settings.manage",
  courseKit: "settings.manage",
  labels: "settings.manage",
  help: "settings.manage",
  skin: "settings.manage",
} as const satisfies Partial<Record<SettingKey, Permission>>;

export type ClaudeSection = keyof typeof CLAUDE_SECTIONS;

/** Why Claude may not prepare a change to the other sections, in words Claude can pass on. */
const KEPT_ON_PAGE: Partial<Record<SettingKey, string>> = {
  sessions:
    "they decide who needs the second sign-in check, how long sign-ins last and who can sign themselves up",
  retention: "a shorter period deletes records for good, and undo cannot bring them back",
  ai: "switching AI on, or choosing its model, decides what the site sends to an outside AI service",
  demo: "a demonstration site replaces its courses, groups and learners every night",
  groupRules: "changing the rule first sorts out anyone in more than one group, which only that page does",
  catalogue: "a category or tag that courses use can only be merged, which only that page checks",
  courseLooks: "a colour scheme is saved from a course's own Course look, where it is seen on a page first",
  claude: "switching Claude's connection on or off is the administrator's own choice",
  userTypes: "user types decide what each person can do",
  profileFields: "profile fields that hold answers have their own rules",
  statistics: "what the site shares with Kanati is the administrator's own choice",
  addons: "switching an add-on on means reading what it will be able to see",
  courseReview: "what a course needs before it is published is the administrator's own choice",
};

/** Fields set by uploading a file, or by adding a skin file, on the page; Claude never changes them. */
const FIXED: Partial<Record<ClaudeSection, readonly string[]>> = {
  branding: ["logoKey", "pictureKey", "faviconKey"],
  certificateLook: ["signatureKey"],
  skin: ["custom"],
};

export const isClaudeSection = (section: string): section is ClaudeSection =>
  Object.hasOwn(CLAUDE_SECTIONS, section);

/**
 * The sections Claude may prepare changes to on this site: the skin only while the hosting has add-ons and skins on
 * (decision 64), so that while they are off there is no skin for Claude to read or choose.
 */
export const claudeSections = (addons: boolean | undefined): ClaudeSection[] =>
  (Object.keys(CLAUDE_SECTIONS) as ClaudeSection[]).filter((s) => addons === true || s !== "skin");

/** Whether Claude may prepare a change to this section for someone with these permissions; if not, why not. */
export function claudeMayPrepare(
  section: string,
  permissions: readonly string[],
  options: { addons?: boolean } = {},
): { ok: true; section: ClaudeSection } | { ok: false; text: string } {
  if (section === "skin" && options.addons !== true)
    return { ok: false, text: `There is no settings section called "${section}" that Claude can change.` };
  if (!isClaudeSection(section)) {
    const why = Object.hasOwn(KEPT_ON_PAGE, section) ? KEPT_ON_PAGE[section as SettingKey] : undefined;
    const name = Object.hasOwn(sectionLabels, section) ? sectionLabels[section as SettingKey] : section;
    return {
      ok: false,
      text: why
        ? `Claude can't change the ${name} settings: ${why}. Change them on the site.`
        : `There is no settings section called "${section}" that Claude can change.`,
    };
  }
  if (!permissions.includes(CLAUDE_SECTIONS[section]))
    return {
      ok: false,
      text: `Your user type can't change the ${sectionLabels[section]} settings on the site, so Claude can't change them for you either.`,
    };
  return { ok: true, section };
}

/** The first field, if any, that a change would alter but Claude may not, in words Claude can pass on. */
export function fixedFieldChanged(section: ClaudeSection, before: object, after: object): string | null {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  for (const field of FIXED[section] ?? [])
    if (canonicalJson(b[field]) !== canonicalJson(a[field]))
      return `${fieldLabels[section][field] ?? field} is changed on its page on the site (by uploading a file or adding a skin), so Claude can't change it.`;
  return null;
}

/** JSON with every object's keys in order, so the same settings always give the same text. */
/** One changed value, before and after, each as whole lines of text: nothing is cut short or summarised. */
export type FullChange = { label: string; before: string[]; after: string[] };

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const humanise = (key: string) => {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const EMAIL_FIELDS: Record<string, string> = {
  on: "Sent",
  optOut: "People can turn it off",
  every: "Repeat every (days)",
  times: "Times at most",
  copyLead: "Copy group leads into the last one",
  hour: "Hour on Mondays",
  subject: "Subject",
  body: "Message",
};

function labelFor(section: SettingKey, path: string[]): string {
  const [top = "", sub, ...rest] = path;
  if (section === "notifications" && sub !== undefined && rest.length === 0) {
    const email = Object.hasOwn(emailInfo, top) ? emailInfo[top as EmailKey].label : humanise(top);
    const field =
      sub === "days" ? (top === "stalled" ? "Days without progress" : "Days before") : EMAIL_FIELDS[sub];
    return `${email}: ${field ?? humanise(sub)}`;
  }
  if (section === "labels" && sub !== undefined && rest.length === 0 && Object.hasOwn(STANDARD, top))
    return `${STANDARD[top as TermKey].one}: ${sub === "one" ? "one" : sub === "many" ? "more than one" : humanise(sub)}`;
  const first = fieldLabels[section][top] ?? humanise(top);
  return [first, ...path.slice(1).map(humanise)].join(": ");
}

function scalar(field: string, v: unknown, section: SettingKey): string {
  if (v === null || v === undefined) return "(none)";
  if (v === "") return "(blank)";
  if (typeof v === "boolean")
    return field === "on" || field.endsWith("On") ? (v ? "On" : "Off") : v ? "Yes" : "No";
  if (typeof v === "number" && section === "notifications" && field === "hour") return clock(v);
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (isPlain(v))
    return Object.entries(v)
      .map(([k, x]) => `${humanise(k)}: ${scalar(k, x, section)}`)
      .join("; ");
  if (Array.isArray(v)) return v.map((x) => scalar(field, x, section)).join(", ");
  return String(v);
}

function lines(section: SettingKey, path: string[], v: unknown): string[] {
  const field = path[path.length - 1] ?? "";
  if (Array.isArray(v)) return v.length ? v.map((x) => scalar(field, x, section)) : ["(none)"];
  return [scalar(field, v, section)];
}

/**
 * Every value that differs between two versions of a section, in full: each nested value on its own row, and each
 * list shown whole, before and after. Field order follows the page's labels, then any others.
 */
export function fullChanges(section: SettingKey, before: object, after: object): FullChange[] {
  const out: FullChange[] = [];
  const walk = (path: string[], b: unknown, a: unknown) => {
    if (canonicalJson(b) === canonicalJson(a)) return;
    if (isPlain(b) && isPlain(a)) {
      const known = path.length === 0 ? Object.keys(fieldLabels[section]) : [];
      const keys = [...new Set([...known, ...Object.keys(a), ...Object.keys(b)])];
      for (const k of keys) walk([...path, k], b[k], a[k]);
      return;
    }
    if (section === "skin" && path.length === 1 && path[0] === "chosen") {
      const name = (s: object) => chosenSkin(s as SkinSettings).name;
      out.push({ label: labelFor(section, path), before: [name(before)], after: [name(after)] });
      return;
    }
    out.push({
      label: labelFor(section, path),
      before: lines(section, path, b),
      after: lines(section, path, a),
    });
  };
  walk([], before, after);
  return out;
}
