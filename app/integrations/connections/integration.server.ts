import type { Integration } from "~/integrations/registry.server";
import { activeCount, clearOutOld, dateKeys, erasePerson, heldAboutPerson } from "./store.server";

/**
 * Inbound connections in the Integrations registry (decisions 42 and 43): its tab, its status line, what it holds
 * about a person, and the clear-out of its call log and remembered answers.
 */
export const connectionsIntegration: Integration = {
  id: "connections",
  name: "Let other systems in",
  term: "API keys",
  description:
    "Give another system, such as your online shop or HR system, a key so it can enrol people on the courses you choose.",
  path: "/admin/integrations/connections",
  async status(services) {
    const n = await activeCount(services.db);
    return n === 0
      ? {
          label: "Not set up yet: no other system has a key to this site.",
          tone: "off",
          state: "off",
          setUp: false,
        }
      : {
          label: `${n === 1 ? "1 other system has a working key" : `${n} other systems have working keys`} to this site.`,
          tone: "ok",
          state: "on",
          setUp: true,
        };
  },
  async hourly({ db, now }) {
    await dateKeys(db);
    await clearOutOld(db, now);
  },
  heldAbout: heldAboutPerson,
  erase: erasePerson,
  clearOut: (db, _retention, now) => clearOutOld(db, now),
};
