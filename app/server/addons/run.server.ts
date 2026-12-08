import type {
  ActionResult,
  AddonPage,
  AddonSite,
  DashboardPanel,
  EventDetails,
  RecordAction,
  Viewer,
} from "~/config/addon-interface";
import {
  ADMIN_SECTIONS,
  type AddonDescription,
  type AddonEvent,
  type AdminSection,
  type Place,
} from "~/config/addons";
import type { Settings } from "~/config/model";
import type { Permission } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { plainVersion, rangeInWords, satisfies } from "~/config/versions";
import { auditEvents } from "~/db/schema";
import type { Database } from "~/server/db";
import { logError, logWarning } from "~/server/log";
import pkg from "../../../package.json";
import { addonHost, type BuiltAddon, builtAddon, builtAddons } from "./built.server";
import { addonSite } from "./site.server";

/**
 * Add-ons while the site runs (docs/features/add-ons.md): which are on, what each adds to the menus, and running
 * the part of an add-on that a place calls for. Every part an add-on supplies is called through here, so one that
 * fails or takes too long never takes the product's own page or action down with it.
 */

/** The version of the product this site runs, which an add-on's `worksWith` is checked against. */
export const PRODUCT_VERSION: string = plainVersion(pkg.version) ?? pkg.version;

/** Why an add-on cannot be switched on with the version the site runs, or null when it can. */
export function versionProblem(
  d: Pick<AddonDescription, "worksWith">,
  version = PRODUCT_VERSION,
): string | null {
  return satisfies(version, d.worksWith)
    ? null
    : `It works with Kanati LMS ${rangeInWords(d.worksWith)}, which does not include ${version}, the version this site runs. It can be switched on once a version of it covers ${version}.`;
}

export type AddonState = {
  addon: BuiltAddon;
  /** Switched on in the settings. */
  on: boolean;
  /** Why it cannot run on this version, or null. */
  problem: string | null;
  /** On, and able to run: only then does anything it adds appear or happen. */
  active: boolean;
};

/** Every add-on built into the site, by name, with whether it is on and able to run. */
export function addonStates(settings: Pick<Settings, "addons">, version = PRODUCT_VERSION): AddonState[] {
  return [...builtAddons()]
    .sort((a, b) => a.description.name.localeCompare(b.description.name))
    .map((addon) => {
      const on = settings.addons.on.includes(addon.description.id);
      const problem = versionProblem(addon.description, version);
      return { addon, on, problem, active: on && !problem };
    });
}

export const activeAddons = (settings: Pick<Settings, "addons">): BuiltAddon[] =>
  addonStates(settings)
    .filter((s) => s.active)
    .map((s) => s.addon);

/** An add-on that is built in, switched on and able to run, or undefined. */
export function activeAddon(settings: Pick<Settings, "addons">, id: string): BuiltAddon | undefined {
  const addon = builtAddon(id);
  return addon && settings.addons.on.includes(id) && !versionProblem(addon.description) ? addon : undefined;
}

type Entry = AddonDescription["adds"][number];
/** Each part an add-on declares for a place, in the order its description file lists them. */
const entries = (d: AddonDescription, place: Place): Entry[] => d.adds.filter((a) => a.place === place);
/** The part of a place with this key, or the one without a key when none is given. */
const entryFor = (d: AddonDescription, place: Place, key?: string): Entry | undefined =>
  d.adds.find((a) => a.place === place && (a.key ?? "") === (key ?? ""));

/** The server code for one part: the one named for the place when it has no key, otherwise by its key. */
function serverPart<P extends "page.admin" | "page.learner" | "dashboard.panel" | "record.action">(
  addon: BuiltAddon,
  place: P,
  key: string | undefined,
) {
  const s = addon.server ?? {};
  const own = <T>(map: Record<string, T> | undefined) =>
    key && map && Object.hasOwn(map, key) ? map[key] : undefined;
  const part = {
    "page.admin": key ? own(s.adminPages) : s.adminPage,
    "page.learner": key ? own(s.learnerPages) : s.learnerPage,
    "dashboard.panel": key ? own(s.dashboardPanels) : s.dashboardPanel,
    "record.action": key ? own(s.recordActions) : s.recordAction,
  }[place];
  return part as P extends "page.admin" | "page.learner"
    ? AddonPage | undefined
    : P extends "dashboard.panel"
      ? DashboardPanel | undefined
      : RecordAction | undefined;
}

/**
 * Where an add-on's pages are: /admin/more/<id> in administration, /more/<id> for learners, with the page's key
 * after it when the add-on has more than one.
 */
export const adminPagePath = (id: string, key?: string) => `/admin/more/${id}${key ? `/${key}` : ""}`;
export const learnerPagePath = (id: string, key?: string) => `/more/${id}${key ? `/${key}` : ""}`;

/** What someone must be able to do to open an add-on's administration page: as for its menu heading. */
export function adminPagePermission(d: AddonDescription, key?: string): Permission {
  return ADMIN_SECTIONS[adminPageSection(d, key)];
}
export const adminPageSection = (d: AddonDescription, key?: string): AdminSection =>
  (entryFor(d, "page.admin", key)?.section as AdminSection | undefined) ?? "Settings";

/** The administration pages that add-ons add, for the people who may open them, each under its menu heading. */
export function addonAdminPages(settings: Pick<Settings, "addons">, held: readonly Permission[]) {
  return activeAddons(settings).flatMap((a) =>
    entries(a.description, "page.admin").flatMap((page) => {
      if (!serverPart(a, "page.admin", page.key)) return [];
      if (!held.includes(adminPagePermission(a.description, page.key))) return [];
      return [
        {
          section: adminPageSection(a.description, page.key),
          label: page.label,
          to: adminPagePath(a.description.id, page.key),
        },
      ];
    }),
  );
}

/** The learner pages that add-ons add, for the learner menu. */
export function addonLearnerPages(settings: Pick<Settings, "addons">) {
  return activeAddons(settings).flatMap((a) =>
    entries(a.description, "page.learner").flatMap((page) =>
      serverPart(a, "page.learner", page.key)
        ? [{ label: page.label, to: learnerPagePath(a.description.id, page.key) }]
        : [],
    ),
  );
}

/** The buttons add-ons put on each finished course in a learner's Record. */
export function addonRecordActions(
  settings: Pick<Settings, "addons">,
): { id: string; label: string; key?: string }[] {
  return activeAddons(settings).flatMap((a) =>
    entries(a.description, "record.action").flatMap((action) =>
      serverPart(a, "record.action", action.key)
        ? [{ id: a.description.id, label: action.label, ...(action.key ? { key: action.key } : {}) }]
        : [],
    ),
  );
}

/**
 * The kinds of block (`course.block`) and the parts of the Look stage (`course.look`) that add-ons switched on add,
 * each with its label and the add-on's name: for the course builder and the course view.
 */
export function addonCourseParts(settings: Pick<Settings, "addons">) {
  const list = (place: "course.block" | "course.look") =>
    activeAddons(settings).flatMap((a) =>
      entries(a.description, place).flatMap((e) =>
        e.key ? [{ addon: a.description.id, key: e.key, label: e.label, name: a.description.name }] : [],
      ),
    );
  return { blocks: list("course.block"), looks: list("course.look") };
}

/** Whether a kind of block from an add-on can be drawn on this site now (the ready-to-publish check). */
export function addonBlockCheck(settings: Pick<Settings, "addons">) {
  const { blocks } = addonCourseParts(settings);
  return (addon: string, key: string) => blocks.some((b) => b.addon === addon && b.key === key);
}

class TookTooLong extends Error {}

/** Runs one part of an add-on, waiting no longer than the host allows (eight seconds on a site). */
async function within<T>(work: Promise<T>, ms = addonHost().waitMs): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TookTooLong("It took too long to answer.")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Writes an add-on's failure to the site's own log and the audit log. Never throws. */
async function recordFailure(db: Database, addon: BuiltAddon, where: string, error: unknown) {
  const reason = String((error as Error)?.message ?? error).slice(0, 300);
  // A refusal has its own entry in the audit log (app/server/addons/site.server.ts), and is one line here.
  if ((error as Error)?.name === "AddonAccessError") {
    logWarning("addon.refused", { addon: addon.description.id, where, reason });
    return;
  }
  logError("addon.failed", error, { addon: addon.description.id, where });
  await db
    .insert(auditEvents)
    .values({
      actorId: null,
      actorKind: "addon",
      action: "addon.failed",
      target: addon.description.id,
      details: { name: addon.description.name, where, reason },
    })
    .catch((e) => logError("addon.failure-record", e));
}

export type Ran<T> = { ok: true; value: T } | { ok: false; message: string };

/** Runs one part of an add-on with the interface it is allowed; a failure comes back as a plain message. */
export async function runPart<T>(
  db: Database,
  addon: BuiltAddon,
  settings: Settings,
  where: string,
  work: (site: AddonSite) => Promise<T>,
): Promise<Ran<T>> {
  try {
    return {
      ok: true,
      value: await within(Promise.resolve().then(() => work(addonSite(db, addon, settings)))),
    };
  } catch (error) {
    await recordFailure(db, addon, where, error);
    return {
      ok: false,
      message:
        (error as Error)?.name === "AddonAccessError"
          ? (error as Error).message
          : `${addon.description.name} could not do that just now. The problem has been recorded for the site's administrators.`,
    };
  }
}

/** What an action must give back, whatever the add-on returned. */
function asResult(value: unknown, name: string): ActionResult {
  const v = (value ?? {}) as Partial<ActionResult>;
  const link =
    v.link && typeof v.link.label === "string" && typeof v.link.href === "string" && safeLink(v.link.href)
      ? { label: v.link.label.slice(0, 80), href: v.link.href }
      : undefined;
  return {
    ok: v.ok !== false,
    message: typeof v.message === "string" && v.message ? v.message.slice(0, 500) : `${name} has done that.`,
    ...(link ? { link } : {}),
  };
}
/** A link an add-on hands back is shown only when it is a page of this site or an https address. */
const safeLink = (href: string) => /^\/(?!\/)/.test(href) || /^https:\/\//.test(href);

/** Plain data only: what an add-on's page loads is sent to the browser as JSON. */
function plain(value: unknown): unknown {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

/** The page an add-on adds, in administration or for learners, when it is on and has one. */
export function addonPage(
  settings: Pick<Settings, "addons">,
  id: string,
  where: "admin" | "learner",
  key?: string,
): { addon: BuiltAddon; label: string; page: AddonPage; key?: string } | undefined {
  const addon = activeAddon(settings, id);
  if (!addon) return undefined;
  const place = where === "admin" ? "page.admin" : "page.learner";
  const declared = entryFor(addon.description, place, key);
  const page = declared ? serverPart(addon, place, declared.key) : undefined;
  return declared && page ? { addon, label: declared.label, page, ...(key ? { key } : {}) } : undefined;
}

export async function loadAddonPage(
  db: Database,
  settings: Settings,
  found: { addon: BuiltAddon; page: AddonPage },
  at: { viewer: Viewer; query: Record<string, string> },
) {
  return runPart(db, found.addon, settings, "its page", async (site) =>
    plain(found.page.load ? await found.page.load(site, at) : null),
  );
}

export async function actOnAddonPage(
  db: Database,
  settings: Settings,
  found: { addon: BuiltAddon; page: AddonPage },
  at: { viewer: Viewer; form: Record<string, string> },
): Promise<ActionResult> {
  const act = found.page.act;
  if (!act) return { ok: false, message: "This page has nothing to send." };
  const r = await runPart(db, found.addon, settings, "its page's form", async (site) =>
    asResult(await act(site, at), found.addon.description.name),
  );
  return r.ok ? r.value : { ok: false, message: r.message };
}

/** Each dashboard panel that add-ons add, with its data, or the reason it could not be shown. */
export async function addonPanels(db: Database, settings: Settings, viewer: Viewer) {
  const panels = activeAddons(settings).flatMap((addon) =>
    entries(addon.description, "dashboard.panel").flatMap((declared) => {
      const panel = serverPart(addon, "dashboard.panel", declared.key);
      return panel ? [{ addon, label: declared.label, key: declared.key, panel }] : [];
    }),
  );
  return Promise.all(
    panels.map(async ({ addon, label, key, panel }) => {
      const r = await runPart(db, addon, settings, "its dashboard panel", async (site) =>
        plain(await panel.load(site, { viewer })),
      );
      return {
        id: addon.description.id,
        ...(key ? { key } : {}),
        name: addon.description.name,
        label,
        ...(r.ok ? { data: r.value, problem: null } : { data: null, problem: r.message }),
      };
    }),
  );
}

/** Runs an add-on's button on a finished course in the learner's Record. */
export async function runRecordAction(
  db: Database,
  settings: Settings,
  id: string,
  at: { viewer: Viewer; courseId: string },
  key?: string,
): Promise<ActionResult> {
  const addon = activeAddon(settings, id);
  const action =
    addon && entryFor(addon.description, "record.action", key)
      ? serverPart(addon, "record.action", key)
      : undefined;
  if (!addon || !action) return { ok: false, message: "That is no longer available." };
  const r = await runPart(db, addon, settings, "its button on Record", async (site) =>
    asResult(await action.run(site, at), addon.description.name),
  );
  return r.ok ? r.value : { ok: false, message: r.message };
}

/** The longest a batch of events (an import of many people, say) is given before the rest are left untold. */
export const EVENTS_WAIT_MS = 20_000;

/**
 * Tells each add-on that is on, and acts on this event, about each time it has happened. One failing never stops
 * another. A long batch that runs out of time stops there, and what was left untold is written to the audit log.
 */
export async function runEvent<E extends AddonEvent>(
  db: Database,
  event: E,
  list: readonly EventDetails[E][],
  budgetMs = EVENTS_WAIT_MS,
) {
  const settings = await loadSettings(db);
  const started = Date.now();
  for (const addon of activeAddons(settings)) {
    if (!addon.description.adds.some((a) => a.place === "event" && a.event === event)) continue;
    const handler = addon.server?.events?.[event];
    if (!handler) continue;
    for (const [i, details] of list.entries()) {
      if (Date.now() - started > budgetMs) {
        await recordFailure(
          db,
          addon,
          `the event ${event}`,
          new Error(`Out of time: it was told about ${i} of ${list.length}.`),
        );
        break;
      }
      await runPart(db, addon, settings, `the event ${event}`, (site) => handler(site, { ...details }));
    }
  }
}

/** What leaves the site while add-ons are on: for the privacy notice (docs/features/add-ons.md, section 6). */
export function addonSends(settings: Pick<Settings, "addons">) {
  return activeAddons(settings).flatMap((a) =>
    a.description.sends.map((s) => ({
      addon: a.description.name,
      to: s.to,
      what: s.what,
      when: s.when,
      host: new URL(s.address).host,
    })),
  );
}
