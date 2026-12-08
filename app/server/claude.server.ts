import { eq } from "drizzle-orm";
import { lower } from "~/config/labels";
import { allUserTypes, type CustomType, DEMO_ADMIN, type Permission, userTypeOf } from "~/config/permissions";
import type { Actor } from "~/config/store.server";
import { loadSettings } from "~/config/store.server";
import { user } from "~/db/schema";
import type { Access } from "~/server/people.server";
import type { AppServices } from "~/server/services";

/**
 * Who may connect Claude to the site (docs/features/admin-assistant.md, section 6): people whose user type includes
 * administration of settings, building courses or reviewing them. A reviewer's Claude reads only the reviews they
 * have turned it on for, and writes nothing but drafts of their own comments (decision 0075). Everyone else,
 * deactivated people, and everyone while the site has connections switched off, is refused.
 */
export const CONNECT_PERMISSIONS: readonly Permission[] = [
  "settings.manage",
  "courses.manage",
  "courses.review",
];

export type ClaudePerson = {
  id: string;
  name: string;
  email: string;
  actor: Actor;
  access: Access;
};

export type ClaudeRefusal = "switched-off" | "not-allowed" | "deactivated" | "unknown";

export const refusalText: Record<ClaudeRefusal, string> = {
  "switched-off":
    "Claude connections are switched off on this site. An administrator can switch them on in Settings, Integrations, Connect Claude.",
  "not-allowed":
    "Your user type doesn't include connecting Claude. It's open to administrators, content managers and reviewers.",
  deactivated: "Your account has been deactivated.",
  unknown: "This account isn't recognised on this site.",
};

/**
 * The user types that may connect Claude, as the site names them, in a sentence: "administrators and content
 * managers", with any of the organisation's own types that may too.
 */
export function whoMayConnect(custom: readonly CustomType[]): string {
  const names = allUserTypes(custom)
    .filter((t) => t.key !== DEMO_ADMIN && t.permissions.some((p) => CONNECT_PERMISSIONS.includes(p)))
    .map((t) => {
      const name = lower(t.label);
      return name.endsWith("s") ? name : `${name}s`;
    });
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

/** Why someone can't connect, in words that name this site's own user types. */
export function refusalWords(refusal: ClaudeRefusal, custom: readonly CustomType[]): string {
  if (refusal !== "not-allowed") return refusalText[refusal];
  return `Your user type doesn't include connecting Claude. It's open to ${whoMayConnect(custom)}.`;
}

/** The person Claude acts for, with exactly their permissions, or why they can't connect. */
export async function claudePerson(
  services: AppServices,
  userId: string,
): Promise<{ person: ClaudePerson; refusal: null } | { person: null; refusal: ClaudeRefusal }> {
  const settings = await loadSettings(services.db, services.siteName);
  if (!settings.claude.on) return { person: null, refusal: "switched-off" };
  const [row] = await services.db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role, banned: user.banned })
    .from(user)
    .where(eq(user.id, userId));
  if (!row) return { person: null, refusal: "unknown" };
  if (row.banned) return { person: null, refusal: "deactivated" };
  const custom = settings.userTypes.custom;
  const type = userTypeOf(row.role, custom);
  // A demo administrator never connects Claude (docs/features/demo-site.md).
  if (type.key === DEMO_ADMIN || !type.permissions.some((p) => CONNECT_PERMISSIONS.includes(p)))
    return { person: null, refusal: "not-allowed" };
  return {
    refusal: null,
    person: {
      id: row.id,
      name: row.name,
      email: row.email,
      actor: { id: row.id, kind: "person" },
      access: { permissions: type.permissions, custom, addons: Boolean(services.addons) },
    },
  };
}
