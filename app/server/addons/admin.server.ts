import { type AddonDescription, settingProblem, settingValues } from "~/config/addons";
import type { Settings } from "~/config/model";
import { type Actor, applyChange } from "~/config/store.server";
import type { Database } from "~/server/db";
import { builtAddon } from "./built.server";
import { versionProblem } from "./run.server";

/**
 * Switching add-ons on and off and saving their settings (docs/features/add-ons.md). Both go through the settings'
 * one route for changes, so each is in the change history, in the audit log, and can be undone.
 */
export type AddonChange =
  | { ok: true; message: string; changeId: string | null }
  | { ok: false; message: string; status: number };

const refuse = (message: string, status = 400): AddonChange => ({ ok: false, message, status });

/**
 * Switches an add-on on or off. Switching on needs the add-on to be built into the site, to work with the version
 * the site runs, and the person to have confirmed the access it will get (`confirmed`).
 */
export async function switchAddon(
  db: Database,
  actor: Actor,
  settings: Settings,
  input: { id: string; on: boolean; confirmed?: boolean },
  siteName?: string,
): Promise<AddonChange> {
  const addon = builtAddon(input.id);
  const current = settings.addons;
  const isOn = current.on.includes(input.id);
  if (!input.on) {
    if (!isOn) return { ok: true, message: "It is already switched off.", changeId: null };
    const r = await applyChange(
      db,
      actor,
      "addons",
      { ...current, on: current.on.filter((x) => x !== input.id) },
      { siteName },
    );
    if (!r.ok) return refuse(Object.values(r.errors)[0] ?? "Not saved.");
    return {
      ok: true,
      message: `${addon?.description.name ?? "The add-on"} is switched off. What it added has gone from the site.`,
      changeId: r.changeId,
    };
  }
  if (!addon) return refuse("That add-on is not part of this site.", 404);
  const problem = versionProblem(addon.description);
  if (problem) return refuse(`${addon.description.name} can't be switched on. ${problem}`, 409);
  if (isOn) return { ok: true, message: `${addon.description.name} is already switched on.`, changeId: null };
  if (!input.confirmed)
    return refuse(`Check what ${addon.description.name} will be able to do, then switch it on.`, 409);
  const r = await applyChange(
    db,
    actor,
    "addons",
    { ...current, on: [...current.on, input.id] },
    { siteName },
  );
  if (!r.ok) return refuse(Object.values(r.errors)[0] ?? "Not saved.");
  return { ok: true, message: `${addon.description.name} is switched on.`, changeId: r.changeId };
}

/** Reads an add-on's settings from its form: each field by its key. A switch left off sends nothing. */
export function settingsFromForm(
  description: Pick<AddonDescription, "settings">,
  form: FormData,
): { values: Record<string, string | number | boolean>; errors: Record<string, string> } {
  const values: Record<string, string | number | boolean> = {};
  const errors: Record<string, string> = {};
  for (const s of description.settings) {
    const raw = form.get(`setting.${s.key}`);
    const text = typeof raw === "string" ? raw.trim() : "";
    const value =
      s.type === "on-off"
        ? raw !== null
        : s.type === "number"
          ? text === ""
            ? Number.NaN
            : Number(text)
          : text;
    const problem = settingProblem(s, value);
    if (problem) errors[s.key] = problem;
    else values[s.key] = value;
  }
  return { values, errors };
}

/** Saves an add-on's own settings. Only values that differ from its defaults are kept. */
export async function saveAddonSettings(
  db: Database,
  actor: Actor,
  settings: Settings,
  id: string,
  values: Record<string, string | number | boolean>,
  siteName?: string,
): Promise<AddonChange> {
  const addon = builtAddon(id);
  if (!addon) return refuse("That add-on is not part of this site.", 404);
  const d = addon.description;
  const kept: Record<string, string | number | boolean> = {};
  for (const s of d.settings) {
    const value = values[s.key];
    if (value === undefined) continue;
    const problem = settingProblem(s, value);
    if (problem) return refuse(problem);
    if (value !== s.default) kept[s.key] = value;
  }
  const { [id]: _was, ...others } = settings.addons.settings;
  const next = {
    ...settings.addons,
    settings: Object.keys(kept).length ? { ...others, [id]: kept } : others,
  };
  const r = await applyChange(db, actor, "addons", next, { siteName });
  if (!r.ok) return refuse(Object.values(r.errors)[0] ?? "Not saved.");
  return {
    ok: true,
    message: r.changeId ? `Saved ${d.name}'s settings.` : "No changes.",
    changeId: r.changeId,
  };
}

/** An add-on's settings as its page shows them: each with its current value. */
export function settingsFor(description: AddonDescription, settings: Pick<Settings, "addons">) {
  const values = settingValues(description, settings.addons.settings[description.id]);
  return description.settings.map((s) => ({ ...s, value: values[s.key] ?? s.default }));
}
