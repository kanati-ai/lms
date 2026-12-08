import { activeFields } from "~/config/profile-fields";
import { acceptancesOf, outstanding } from "~/server/policies.server";
import { missingRequired, valuesFor } from "~/server/profile-fields.server";
import type { AppServices } from "~/server/services";
import { needsName } from "~/server/sign-in.server";

/**
 * The welcome screen at first sign-in (docs/features/learner-journey.md, section 1). A first visit is one
 * before the person has accepted anything; the welcome is shown then if there is anything to ask: the terms
 * of use or privacy notice, their name (when they signed themselves up) or a required field they fill in.
 * Afterwards the consent page and the profile page ask for anything new, as before.
 */
export async function welcomeDue(services: Pick<AppServices, "db" | "secret">, userId: string) {
  if ((await acceptancesOf(services.db, userId)).length > 0) return false;
  return (
    (await outstanding(services.db, userId)).length > 0 ||
    (await needsName(services.db, userId)) ||
    (await missingRequired(services.db, services.secret, userId)).length > 0
  );
}

/** What the welcome screen asks: the documents to accept and the required fields the person fills in. */
export async function welcomeAsks(services: Pick<AppServices, "db" | "secret">, userId: string) {
  const due = await outstanding(services.db, userId);
  const profile = await valuesFor(services.db, services.secret, userId, { personal: true });
  const fields = activeFields(profile.defs)
    .filter((f) => f.required && f.fill === "person")
    .map((def) => ({ def, value: profile.values[def.key] ?? "" }));
  return { due, fields };
}

/**
 * Where a person goes after the welcome: Home, whose card offers their first course under Start here. Opening a course
 * straight after the privacy notice put its own starting questions in front of someone who had not yet seen the site
 * (decision 0081).
 */
export const afterWelcome = () => "/home";
