import type { AddonServer } from "~/config/addon-interface";
import type { AddonDescription, AddonWords, SettingValue } from "~/config/addons";
import type { FileScanner } from "~/server/file-scan";
import type { Storage } from "~/server/storage/types";

/**
 * The add-ons built into this site (docs/features/add-ons.md). They are put into the site when it is built, from
 * its `addons` folder, and never fetched while it runs. The site's entry point (server/app.ts for Node.js,
 * workers/app.ts for Cloudflare) hands them over once, as it starts, together with what the add-ons' own interface
 * needs from the host. Nothing here loads them itself, so code used outside a built site (scripts, tests) can use
 * the files that read this list without having any add-ons.
 */
export type BuiltAddon = {
  /** Its folder's name inside the add-ons folder. */
  folder: string;
  description: AddonDescription;
  server: AddonServer;
};

export type AddonHost = {
  addons: readonly BuiltAddon[];
  /** The site's secret, for reading profile fields kept encrypted (access `people.contact`). */
  secret: string;
  /** How an add-on's requests leave the site; the tests put their own in its place. */
  fetch: typeof fetch;
  /** The longest one part of an add-on is waited for, in milliseconds, so a slow one cannot hold a page up. */
  waitMs: number;
  /** The site's file storage, for each add-on's own files (access `storage.own`); none until the site sets it. */
  storage: Storage | null;
  /** The hosting's virus scanner, for each add-on's own files (ASVS 12.4.2); none until the site sets it. */
  fileScan?: FileScanner;
};

let host: AddonHost = {
  addons: [],
  secret: "",
  fetch: (...args) => fetch(...args),
  waitMs: 8_000,
  storage: null,
};

/** Called by the site's entry point as it starts, and by tests. Anything left out stays as it was. */
export function setAddonHost(next: Partial<AddonHost>) {
  host = { ...host, ...next };
}

export const addonHost = (): AddonHost => host;
export const builtAddons = (): readonly BuiltAddon[] => host.addons;
export const builtAddon = (id: string): BuiltAddon | undefined =>
  host.addons.find((a) => a.description.id === id);

/** The words the change history uses for each add-on built in (app/config/addons.ts, describeAddonsChange). */
export function addonWords(): AddonWords {
  return (id) => {
    const d = builtAddon(id)?.description;
    if (!d) return undefined;
    return {
      name: d.name,
      labels: Object.fromEntries(d.settings.map((s) => [s.key, s.label])),
      defaults: Object.fromEntries(d.settings.map((s) => [s.key, s.default])) as Record<string, SettingValue>,
      emails: Object.fromEntries(
        d.adds.flatMap((a) => (a.place === "email" && a.key ? [[a.key, a.label]] : [])),
      ),
    };
  };
}
