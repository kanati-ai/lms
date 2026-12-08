import type { EventDetails } from "~/config/addon-interface";
import type { AddonEvent } from "~/config/addons";
import { webhooksOn } from "~/integrations/webhooks/host";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { builtAddons } from "./built.server";

/**
 * Tells the add-ons that are switched on that something has happened (docs/features/add-ons.md, the `event`
 * place). Called from where each event really happens, after the product's own work is saved. It never throws and
 * never changes the result of what called it: an add-on that fails is written to the audit log and the site's own
 * log, and the others still run. With no add-ons built in it does nothing at all.
 *
 * The same events go to the Integrations package's webhooks (decision 45), which queue a message for each webhook
 * that asks for them, only while the hosting has the package on.
 */
export async function emitAddonEvent<E extends AddonEvent>(
  db: Database,
  event: E,
  details: EventDetails[E] | readonly EventDetails[E][],
): Promise<void> {
  const list: readonly EventDetails[E][] = Array.isArray(details) ? details : [details as EventDetails[E]];
  if (list.length === 0) return;
  if (webhooksOn())
    try {
      // Loaded only while the package is on, which also keeps these files free of the webhooks' own.
      const { queueSiteEvent } = await import("~/integrations/webhooks/points.server");
      await queueSiteEvent(db, event, list);
    } catch (error) {
      logError("webhooks.event", error, { event });
    }
  if (builtAddons().length === 0) return;
  try {
    // Loaded only when there is an add-on to tell, which also keeps the files that raise events (enrolling,
    // completing) from depending on the add-ons' interface, which itself uses them.
    const { runEvent } = await import("./run.server");
    await runEvent(db, event, list);
  } catch (error) {
    logError("addons.event", error, { event });
  }
}
