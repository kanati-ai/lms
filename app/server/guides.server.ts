import { type Guide, READERS, readersFor } from "~/config/guides";
import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { guides } from "~/guides";
import { integrationGuides } from "~/integrations/guides";
import { managedGroups } from "~/server/group-managers.server";
import type { AppServices } from "~/server/services";

/** The core guides about add-ons and skins, which a site lists only while they are switched on (decision 64). */
export const ADDON_GUIDES: readonly string[] = ["ADM-SET-EX-01", "ADM-SET-EX-02", "ADM-SET-HT-03"];

/**
 * Every guide on this site: the core guides, and the Integrations package's only while its switch is on
 * (decision 42), so a site without the package never lists, opens or offers them. The guides about add-ons and
 * skins are left out in the same way while their switch is off (decision 64).
 */
export const siteGuides = (integrations: boolean | undefined, addons?: boolean): Guide[] =>
  (integrations ? [...guides, ...integrationGuides] : guides).filter(
    (g) => addons === true || !ADDON_GUIDES.includes(g.id),
  );

/** The guides someone may see: those for what they can do (docs/features/training-and-guides.md, section 1). */
export async function guidesFor(
  services: Pick<AppServices, "db" | "siteName" | "integrations" | "addons">,
  user: { id: string; role: string | null },
): Promise<Guide[]> {
  const s = await loadSettings(services.db, services.siteName);
  const readers = new Set(readersFor(userTypeOf(user.role, s.userTypes.custom).permissions));
  if ((await managedGroups(services.db, user.id)).length) readers.add("lead");
  return siteGuides(services.integrations, services.addons)
    .filter((g) => readers.has(g.reader))
    .sort((a, b) => READERS.indexOf(a.reader) - READERS.indexOf(b.reader) || a.id.localeCompare(b.id));
}
