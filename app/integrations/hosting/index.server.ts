import type { Integration } from "~/integrations/registry.server";
import { HOSTING_NAME, HOSTING_PATH, PROVIDER_NAMES } from "./config";
import { buildPanel } from "./costs";
import { clearOutDays, readIfDue, storedFigures } from "./daily.server";
import { CLOUDFLARE } from "./prices";
import { savedProviders } from "./secrets.server";

/**
 * Hosting costs as an integration (decision 62): its entry in the registry, and the registry's points it uses: its
 * tile on the Integrations home, the once-a-day read from the hourly jobs, its panel on the dashboard and the
 * clear-out of its daily rows. Everything else about it is in this folder.
 */
export const hostingCosts: Integration = {
  id: "hosting",
  name: HOSTING_NAME,
  term: "Usage and billing",
  description:
    "Which plans the site runs on, how much of what they include is used this month, and what it is costing, read once a day from your own Cloudflare and PlanetScale accounts.",
  path: HOSTING_PATH,

  async status(services) {
    const saved = await savedProviders(services.db);
    if (saved.length === 0)
      return {
        label:
          "Not set up yet: add read-only keys to your hosting accounts to see their use and cost on the dashboard.",
        tone: "off",
        state: "off",
        setUp: false,
      };
    const names = saved.map((p) => PROVIDER_NAMES[p]).join(" and ");
    return {
      label: `On: ${names} ${saved.length === 1 ? "is" : "are"} read once a day, and shown on the dashboard.`,
      tone: "ok",
      state: "on",
      setUp: true,
    };
  },

  async hourly({ db, secret, now }) {
    await readIfDue(db, secret, now);
  },

  async dashboardPanel(db, can, now) {
    const saved = await savedProviders(db);
    if (saved.length === 0) return null;
    const { latest, history } = await storedFigures(db, saved, now);
    return buildPanel(latest, history, { now, mayManage: can("settings.manage") });
  },

  async clearOut(db, _retention, now) {
    return { hostingDays: await clearOutDays(db, now) };
  },

  // The file storage Cloudflare's plan includes before it charges for more (prices.ts), offered beside the File
  // storage setting once Cloudflare's keys are saved (decision 0085). PlanetScale's storage is the database's.
  async storageIncluded(db) {
    const saved = await savedProviders(db);
    return saved.includes("cloudflare")
      ? { gb: CLOUDFLARE.storage.includedGb, from: PROVIDER_NAMES.cloudflare }
      : null;
  },
};
