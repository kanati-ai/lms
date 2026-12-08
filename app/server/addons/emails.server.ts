import type { AddonEmail } from "~/config/addon-interface";
import type { AddonDescription } from "~/config/addons";
import type { Settings } from "~/config/model";
import type { BuiltAddon } from "./built.server";
import { activeAddons } from "./run.server";

/**
 * The emails add-ons list in Notifications (docs/features/add-ons.md, the `email` place). Each has the add-on's own
 * standard wording, its own on/off switch and wording an administrator may change, kept in the add-ons section of
 * the settings. An add-on sends one through the site's email queue, with access `email.send`, only while it is on.
 */

/** Details every email can fill in, as the product's own emails do. */
export const COMMON_PLACEHOLDERS: Record<string, string> = {
  name: "their full name",
  firstName: "their first name",
  site: "the site's name",
  signInLink: "the address to sign in",
};
const PLACEHOLDER = /^[a-zA-Z][a-zA-Z0-9]{0,30}$/;

export type AddonEmailRef = {
  addon: BuiltAddon;
  key: string;
  label: string;
  about: string;
  when: string;
  /** Every detail it can fill in, the common ones first. */
  placeholders: { key: string; help: string }[];
  /** The add-on's own wording. */
  standard: { subject: string; body: string };
  /** The wording it is sent in: an administrator's, or the add-on's own. */
  wording: { subject: string; body: string };
  /** Changed from the add-on's own wording. */
  changed: boolean;
  on: boolean;
  /** Why it cannot be sent at all, or null. */
  problem: string | null;
};

/** Why wording cannot be used, or null: its length, and only the details it can fill in. */
export function wordingProblem(
  wording: { subject: string; body: string },
  allowed: readonly string[],
): string | null {
  const subject = wording.subject.trim();
  const body = wording.body.trim();
  if (!subject) return "Enter a subject.";
  if (subject.length > 150) return "Keep the subject under 150 characters.";
  if (!body) return "Enter the email's text.";
  if (body.length > 5000) return "Keep the text under 5,000 characters.";
  const used = [...`${subject}\n${body}`.matchAll(/\{([^{}]*)\}/g)].map((m) => String(m[1]));
  const unknown = used.filter((u) => !allowed.includes(u));
  return unknown.length ? `Use only these details: ${allowed.map((a) => `{${a}}`).join(", ")}.` : null;
}

/** One email of one add-on, as Notifications shows it. */
function refFor(
  settings: Pick<Settings, "addons">,
  addon: BuiltAddon,
  entry: AddonDescription["adds"][number],
) {
  const key = entry.key as string;
  const emails = addon.server?.emails;
  const def: AddonEmail | undefined = emails && Object.hasOwn(emails, key) ? emails[key] : undefined;
  const own = Object.entries(def?.placeholders ?? {})
    .filter(([k]) => PLACEHOLDER.test(k) && !(k in COMMON_PLACEHOLDERS))
    .slice(0, 30)
    .map(([k, help]) => ({ key: k, help: String(help).slice(0, 80) }));
  const placeholders = [
    ...Object.entries(COMMON_PLACEHOLDERS).map(([k, help]) => ({ key: k, help })),
    ...own,
  ];
  const standard = { subject: String(def?.subject ?? "").trim(), body: String(def?.text ?? "").trim() };
  const set = settings.addons.emails[addon.description.id]?.[key];
  const wording = { subject: set?.subject ?? standard.subject, body: set?.body ?? standard.body };
  const allowed = placeholders.map((p) => p.key);
  const problem = !def
    ? `${addon.description.name} has no wording for this email.`
    : wordingProblem(standard, allowed)
      ? `${addon.description.name}'s own wording for this email cannot be used: ${wordingProblem(standard, allowed)}`
      : null;
  return {
    addon,
    key,
    label: entry.label,
    about: String(def?.about ?? "").slice(0, 160),
    when: String(def?.when ?? "").slice(0, 160),
    placeholders,
    standard,
    wording,
    changed: Boolean(set?.subject !== undefined || set?.body !== undefined),
    on: set?.on ?? true,
    problem,
  } satisfies AddonEmailRef;
}

/** Every email that add-ons switched on list, in the order of the add-ons' names. */
export function addonEmails(settings: Pick<Settings, "addons">): AddonEmailRef[] {
  return activeAddons(settings).flatMap((addon) =>
    addon.description.adds.flatMap((a) => (a.place === "email" && a.key ? [refFor(settings, addon, a)] : [])),
  );
}

export const findAddonEmail = (settings: Pick<Settings, "addons">, id: string, key: string) =>
  addonEmails(settings).find((e) => e.addon.description.id === id && e.key === key);

/** The one email of an add-on, whether or not the add-on is on: for sending from its own code. */
export function ownAddonEmail(settings: Pick<Settings, "addons">, addon: BuiltAddon, key: string) {
  const entry = addon.description.adds.find((a) => a.place === "email" && a.key === key);
  return entry ? refFor(settings, addon, entry) : undefined;
}
