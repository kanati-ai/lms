import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { AddonTabs } from "~/components/addon-parts";
import { secondaryButton } from "~/components/forms";
import { PhoneHead, Tag } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingsForm,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { NotSaved, useVisitorDemo } from "~/components/visitor-demo";
import { menuPermission } from "~/config/admin-menu";
import {
  allSkins,
  type Check,
  checkSkinFile,
  EXAMPLE_SKIN_FILE,
  MOST_CUSTOM_SKINS,
  readability,
  readabilityProblem,
  type SiteColours,
  type SkinEntry,
  type SkinLook,
  shownRatio,
  skinColours,
} from "~/config/skins";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { previewSkin } from "~/lib/skin-preview";
import { useUntilNextStep } from "~/lib/until-next-step";
import { builtAddons } from "~/server/addons/built.server";
import { requireAddons } from "~/server/addons/guard.server";
import { KANATI_ADDON_LIST, publishedCheck } from "~/server/addons/published.server";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/skins";

/**
 * Skins (docs/features/skins.md): choose a skin and see it across the whole page at once, with its readability
 * checks. The choice is a settings form (docs/features/next-gen-look.md, "A settings form"): it is listed in the
 * Changes panel in words before it is saved, and saved through the configuration model with undo. A skin of the
 * organisation's own is added from a skin description file, which is checked before it is kept. In the menu's
 * terms a skin is an add-on, so this page is the Skins tab of the Add-ons pages (/admin/add-ons/skins).
 */

const SUB = "Settings · how the whole site looks";

export const handle: FrameHandle = {
  title: "Skins",
  guides: ["ADM-SET-HT-03"],
  frame: {
    title: "heading",
    sub: () => SUB,
    // Skins are an add-on in the menu's terms: a tab of the Add-ons pages, which sit under Settings.
    trail: () => ({ above: [{ label: "Settings", to: "/admin/settings" }] }),
    panel: () => changesPanel(),
    panelStarts: "folded",
  },
};

export function meta() {
  return [{ title: "Skins | Administration" }];
}

/** A skin description file is a few hundred characters; anything much bigger is not one. */
const LARGEST_FILE = 20_000;

const siteColours = (branding: SiteColours): SiteColours => ({
  primaryColour: branding.primaryColour,
  primaryTextColour: branding.primaryTextColour,
});

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const [settings, found] = await Promise.all([
    loadSettings(services.db, services.siteName),
    publishedCheck(services.db),
  ]);
  // The site's own skins that came from the list of published add-ons, to be marked as from the catalogue.
  const source = services.addonList ?? KANATI_ADDON_LIST;
  const published = new Set(
    (found?.url === source.url ? (found.list?.addons ?? []) : [])
      .filter((e) => e.kind === "skin")
      .map((e) => e.id),
  );
  return {
    skin: settings.skin,
    site: siteColours(settings.branding),
    // How many add-ons the site has, for the tab beside this one.
    addons: builtAddons().length,
    fromCatalogue: settings.skin.custom.filter((c) => published.has(c.id)).map((c) => c.id),
  };
}

/** The one setting of the form, and how it reads in the list of changes: the skin's name. */
const fieldsFor = (skins: { id: string; name: string }[]): SettingFields => ({
  chosen: {
    label: "The skin the site uses",
    inChanges: "Skin",
    words: (v) => skins.find((s) => s.id === v)?.name ?? "(a skin no longer on this site)",
  },
});

type Result =
  /** The form's save, or an undo: said in the form's own bar. */
  | { stage: "form"; ok: boolean; message: string; changeId?: string | null }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | {
      stage: "preview";
      values: Record<string, string>;
      lines: { label: string; before: string; after: string }[];
    }
  /** Adding or removing a skin of the site's own: said above the page, with its reasons. */
  | { stage: "file"; ok: boolean; message: string; reasons?: string[]; changeId?: string | null };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    const from = form.get("from") === "file" ? "file" : "form";
    return data<Result>({ stage: from, ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  const settings = await loadSettings(services.db, services.siteName);
  const current = settings.skin;
  const site = siteColours(settings.branding);
  const refuse = (message: string, reasons?: string[], status = 400) =>
    data<Result>({ stage: "file", ok: false, message, ...(reasons ? { reasons } : {}) }, { status });
  const save = async (next: typeof current, saved: string) => {
    const r = await applyChange(services.db, actor, "skin", next, { siteName: services.siteName });
    if (!r.ok) return refuse(Object.values(r.errors)[0] ?? "Not saved.");
    return data<Result>({
      stage: "file",
      ok: true,
      message: r.changeId ? saved : "No changes.",
      changeId: r.changeId,
    });
  };

  if (intent === "apply" || intent === "preview") {
    const values = { chosen: String(form.get("chosen") ?? "") };
    const skins = allSkins(current);
    const chosen = skins.find((s) => s.id === values.chosen);
    const wrong = (message: string) =>
      data<Result>({ stage: "errors", values, errors: { chosen: message } }, { status: 400 });
    if (!chosen) return wrong("Choose a skin from the list.");
    const problem = readabilityProblem(readability(chosen.look, site));
    if (problem) return wrong(problem);
    if (intent === "preview")
      return data<Result>({
        stage: "preview",
        values,
        lines: describeChanges(fieldsFor(skins), { chosen: current.chosen }, values),
      });
    const r = await applyChange(
      services.db,
      actor,
      "skin",
      { ...current, chosen: chosen.id },
      { siteName: services.siteName },
    );
    if (!r.ok) return wrong(Object.values(r.errors)[0] ?? "Not saved.");
    return data<Result>({
      stage: "form",
      ok: true,
      message: r.changeId
        ? `Saved. The site now uses ${chosen.name}: everyone sees it the next time a page opens.`
        : "Nothing had changed, so nothing was saved.",
      changeId: r.changeId,
    });
  }

  if (intent === "add") {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return refuse("Choose a skin file to add.");
    if (file.size > LARGEST_FILE)
      return refuse(`${file.name} was not added.`, [
        "A skin description file is small, and this file is too big to be one.",
      ]);
    const checked = checkSkinFile(await file.text(), site);
    if (!checked.ok) return refuse(`${file.name} was not added.`, checked.errors);
    const replaces = current.custom.some((c) => c.id === checked.skin.id);
    const custom = [...current.custom.filter((c) => c.id !== checked.skin.id), checked.skin];
    if (custom.length > MOST_CUSTOM_SKINS)
      return refuse(`${file.name} was not added.`, [
        `A site can hold ${MOST_CUSTOM_SKINS} skins of its own. Remove one first.`,
      ]);
    return save(
      { ...current, custom },
      replaces
        ? `Replaced ${checked.skin.name} with the new file.`
        : `Added ${checked.skin.name}. Choose it to see it across this page, then save.`,
    );
  }

  if (intent === "remove") {
    const id = String(form.get("id") ?? "");
    const skin = current.custom.find((c) => c.id === id);
    if (!skin) return refuse("That skin is no longer on this site.", undefined, 404);
    if (id === current.chosen)
      return refuse(
        `The site is using ${skin.name}. Choose another skin and save, then remove it.`,
        undefined,
        409,
      );
    return save({ ...current, custom: current.custom.filter((c) => c.id !== id) }, `Removed ${skin.name}.`);
  }
  return refuse("That could not be done.");
}

const FONTS: Record<string, string> = {
  system: '-apple-system, system-ui, "Segoe UI", Helvetica, Arial, sans-serif',
  serif: '"Iowan Old Style", Georgia, "Times New Roman", serif',
  rounded:
    'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", system-ui, sans-serif',
};
const CORNERS = { round: "9px", soft: "5px", square: "1px" } as const;
/** The product's own edge, menu and shadow in the small window, where a skin gives none. */
const KANATI_WINDOW = {
  light: {
    edge: "rgba(60, 60, 67, 0.12)",
    menu: "linear-gradient(180deg, rgba(240, 245, 254, 0.9), rgba(232, 239, 252, 0.8))",
    shadow: "0 1px 2px rgba(23, 40, 69, 0.08), 0 4px 10px rgba(23, 40, 69, 0.08)",
  },
  dark: {
    edge: "rgba(255, 255, 255, 0.09)",
    menu: "linear-gradient(180deg, rgba(58, 60, 70, 0.9), rgba(38, 40, 48, 0.8))",
    shadow: "0 1px 2px rgba(0, 0, 0, 0.4)",
  },
} as const;

/** The colours and shapes of the small window drawn in a skin's card, for light and for dark. */
function windowStyle(look: SkinLook): React.CSSProperties {
  const vars: Record<string, string> = {
    "--w-r": CORNERS[look.corners ?? "round"],
    "--w-font": FONTS[look.text ?? "system"] ?? (FONTS.system as string),
    "--w-hfont": FONTS[look.headings ?? "system"] ?? (FONTS.system as string),
  };
  for (const theme of ["light", "dark"] as const) {
    const t = theme === "light" ? "l" : "d";
    const c = skinColours(look, theme);
    const own = look[theme];
    const kanati = KANATI_WINDOW[theme];
    vars[`--w${t}-bg`] = c.ground;
    vars[`--w${t}-card`] = c.card;
    vars[`--w${t}-ink`] = c.ink;
    vars[`--w${t}-mid`] = c.muted;
    vars[`--w${t}-edge`] = own ? own.line : kanati.edge;
    vars[`--w${t}-menu`] = own || look.panels === "solid" ? c.panel : kanati.menu;
    vars[`--w${t}-sh`] = look.shadows === "flat" ? "none" : kanati.shadow;
  }
  return vars as React.CSSProperties;
}

/** A small drawn window: a menu, a heading and two cards, in the skin's own colours and shapes. */
function SkinWindow({ look }: { look: SkinLook }) {
  return (
    <span className="k-skin-win" style={windowStyle(look)} aria-hidden="true">
      <span className="k-skin-win-m">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="k-skin-win-r">
        <span className="k-skin-win-h">Dashboard</span>
        <span className="k-skin-win-c">
          <span>
            <i />
            <i />
            <i />
            <u />
          </span>
          <span>
            <i />
            <i />
            <i />
          </span>
        </span>
      </span>
    </span>
  );
}

function CheckRow({ check }: { check: Check }) {
  return (
    <li className={`k-bck ${check.ok ? "ok" : "no"}`} data-check={check.ok ? "pass" : "fail"}>
      <span className="k-bckm" aria-hidden="true">
        {check.ok ? "✓" : "!"}
      </span>
      <span className="k-bckt">{check.text}</span>
      <b>{shownRatio(check.ratio)}</b>
      <span className="sr-only">{check.ok ? ", passes" : `, fails: it needs ${check.least} to 1`}</span>
    </li>
  );
}

/**
 * The skins drawn as cards to choose from: the form's control for "The skin the site uses". Once scripts run, a
 * card shows its skin across the page and the choice is sent as a hidden field. Before they load, each card sends
 * the form with its skin, and the next page lists the change to check before it is saved.
 */
function SkinCards({
  skins,
  saved,
  site,
  fromCatalogue,
  removeForm,
  onSay,
}: {
  skins: SkinEntry[];
  saved: string;
  site: SiteColours;
  fromCatalogue: string[];
  removeForm: string;
  onSay: (words: string) => void;
}) {
  const control = useSettingControl();
  const busy = useNavigation().state !== "idle";
  const [running, setRunning] = useState(false);
  useEffect(() => setRunning(true), []);
  return (
    <>
      {!running && <input type="hidden" name="intent" value="preview" />}
      {/* Drawn afresh once scripts run, so nothing marked on the cards as buttons that send the form (the visitor
          demo's lock) stays on them as buttons that only choose. */}
      {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form's group of fields */}
      <div
        key={running ? "running" : "sent"}
        className="k-skins"
        role="group"
        aria-label="Skins"
        aria-describedby={control.describedBy}
      >
        {skins.map((s) => {
          const failing = readabilityProblem(readability(s.look, site));
          const on = s.id === control.value;
          return (
            <div className="k-skin-cell" key={s.id} data-skin={s.id}>
              <button
                type={running ? "button" : "submit"}
                name={running ? undefined : control.name}
                value={running ? undefined : s.id}
                className="k-skin"
                aria-pressed={on}
                aria-disabled={failing ? true : undefined}
                onClick={() => {
                  if (failing) {
                    onSay(`${s.name} can't be used with your colour.`);
                    return;
                  }
                  control.set(s.id);
                  onSay(
                    s.id === saved
                      ? `Showing ${s.name}, the skin the site uses now.`
                      : `Showing ${s.name} across this page. Save to keep it.`,
                  );
                }}
              >
                <SkinWindow look={s.look} />
                <span className="k-skin-on" aria-hidden="true">
                  ✓
                </span>
                <span className="k-skin-meta">
                  <span className="k-skin-name">{s.name}</span>
                  <span className="k-skin-by">
                    {s.maker}{" "}
                    <Tag tone={s.builtIn ? "accent" : "plain"}>
                      {s.builtIn
                        ? "Built in"
                        : fromCatalogue.includes(s.id)
                          ? "From the catalogue"
                          : "Your own"}
                    </Tag>
                  </span>
                  <span className="k-skin-line">{s.summary}</span>
                  {failing && <span className="k-skin-no">{failing}</span>}
                </span>
              </button>
              {!s.builtIn && (
                <div className="k-skin-under">
                  {s.id === saved ? (
                    <span>The site is using this skin, so it can't be removed.</span>
                  ) : (
                    // Sends the form of its own drawn under the settings: a form cannot hold another.
                    <button
                      type="submit"
                      form={removeForm}
                      name="id"
                      value={s.id}
                      className={`${secondaryButton} k-btn-sm`}
                      disabled={busy}
                    >
                      Remove<span className="sr-only"> {s.name}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {/* After the cards: a card pressed before scripts load is sent first, so its skin is the one read. */}
      <input type="hidden" name={control.name} value={control.value} />
    </>
  );
}

export default function Skins({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const visitors = useVisitorDemo();
  const result = actionData as Result | undefined;
  const { site } = loaderData;
  const saved = loaderData.skin.chosen;
  const skins: SkinEntry[] = useMemo(() => allSkins(loaderData.skin), [loaderData.skin]);
  const fields = useMemo(() => fieldsFor(skins), [skins]);
  const savedValues = useMemo(() => ({ chosen: saved }), [saved]);
  const draft = useSettingsDraft({
    fields,
    saved: savedValues,
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "form" ? result : null,
  });
  const [said, setSaid] = useState("");
  const clearSaid = useCallback(() => setSaid(""), []);
  const [guide, setGuide] = useState(false);
  const guideId = useId();
  const removeId = useId();
  const addForm = useRef<HTMLFormElement>(null);
  const chosen =
    skins.find((s) => s.id === draft.values.chosen) ?? (skins.find((s) => s.id === saved) as SkinEntry);
  const checks = readability(chosen.look, site);

  // The skin chosen here is shown across the whole page until it is saved or the page is left.
  const look = chosen.id === saved ? null : chosen.look;
  useEffect(() => {
    previewSkin(look);
  }, [look]);
  useEffect(() => () => previewSkin(null), []);
  // What was just done stays on screen until the person moves on (WCAG 2.2.1).
  useUntilNextStep(Boolean(said), clearSaid);

  const fileResult = result?.stage === "file" ? result : null;
  const formResult =
    result?.stage === "form"
      ? {
          ok: result.ok,
          message:
            result.ok && result.changeId ? (
              <>
                {result.message} It is in the <Link to="/admin/history">change history</Link>.
              </>
            ) : (
              result.message
            ),
        }
      : null;

  return (
    <div className="k-page st-page st-page-wide">
      <PhoneHead title="Skins" sub={SUB} />
      <p className="st-lead">
        A skin sets the site's surfaces, shapes, type and shadows. Your colour, logo and wording from{" "}
        <a href="/admin/settings" className="k-lnk">
          Site and branding
        </a>{" "}
        stay on top of any skin. Choose one to see it across this page before you save.
      </p>
      <div className="mb-3">
        <AddonTabs count={loaderData.addons} />
      </div>
      {fileResult && (
        <div
          className={`k-note mb-3 flex flex-wrap items-center justify-between gap-3 ${fileResult.ok ? "k-note-ok" : "k-note-bad"}`}
          data-skin-result={fileResult.ok ? "ok" : "refused"}
        >
          <div role={fileResult.ok ? "status" : "alert"} className="min-w-0 space-y-1">
            <p className={fileResult.reasons ? "font-semibold" : undefined}>
              {fileResult.message}
              {fileResult.changeId ? " Listed in the change history." : ""}
            </p>
            {fileResult.reasons && (
              <ul className="list-disc space-y-0.5 pl-5">
                {fileResult.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
          </div>
          {fileResult.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="from" value="file" />
              <input type="hidden" name="changeId" value={fileResult.changeId} />
              <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                Undo
              </button>
            </Form>
          )}
        </div>
      )}
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/add-ons/skins">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      {visitors && look && <NotSaved>The skin shows across this page while you stay here.</NotSaved>}

      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={formResult}
        undo={result?.stage === "form" && result.changeId ? { changeId: result.changeId } : null}
        after={
          <>
            <Form method="post" id={removeId} hidden>
              <input type="hidden" name="intent" value="remove" />
            </Form>
            <SettingGroup title="Your own skin">
              <SettingNote>
                <p>
                  A skin is one small file with no code in it. Add one made for your organisation, for this
                  site only.
                </p>
              </SettingNote>
              <div className="k-skins-body pt-1">
                <div className="k-skin-make">
                  <ol className="k-skin-steps">
                    <li>Make it from the guide</li>
                    <li>Add it here, checked straight away</li>
                  </ol>
                  <div className="k-skin-acts">
                    <button
                      type="button"
                      className="k-btn k-btn-alt"
                      aria-expanded={guide}
                      aria-controls={guideId}
                      onClick={() => setGuide((g) => !g)}
                    >
                      How to make a skin
                    </button>
                    <Form
                      method="post"
                      encType="multipart/form-data"
                      ref={addForm}
                      className="flex flex-wrap gap-2"
                    >
                      <input type="hidden" name="intent" value="add" />
                      <label className="k-btn k-btn-alt k-upload">
                        <input
                          type="file"
                          name="file"
                          accept=".json,application/json"
                          className="sr-only"
                          onChange={(e) => {
                            if (e.currentTarget.files?.length) addForm.current?.requestSubmit();
                          }}
                        />
                        Add a skin file
                      </label>
                      <noscript>
                        <button type="submit" className="k-btn k-btn-alt">
                          Check and add it
                        </button>
                      </noscript>
                    </Form>
                    {/* Said beforehand, as choosing the file is what adds it (WCAG 3.2.2). */}
                    <p className="text-xs text-(--ink2)" data-skin-add-note="">
                      Choosing a file checks it and adds the skin straight away.
                    </p>
                  </div>
                </div>
                <div id={guideId} className="k-skin-guide" hidden={!guide}>
                  <p>
                    A skin is a text file called <code>addon.json</code>. It names the skin and who made it,
                    then gives five colours for light and five for dark (the page, cards, words, grey words
                    and edges), and a choice for each of panels (<code>glass</code> or <code>solid</code>),
                    corners (<code>round</code>, <code>soft</code> or <code>square</code>), shadows (
                    <code>soft</code> or <code>flat</code>) and the fonts for headings and text (
                    <code>system</code>, <code>serif</code> or <code>rounded</code>). Your main colour is
                    never part of a skin.
                  </p>
                  <p>Copy this example into a file, change the colours and choices, and add it here:</p>
                  <pre>
                    <code>{EXAMPLE_SKIN_FILE}</code>
                  </pre>
                  <p>
                    When you add the file it is checked straight away. Words must stand out from the page,
                    cards and fields by at least 4.5 to 1 in light and in dark, and the edges of fields and
                    buttons by at least 3 to 1. A file that fails is not added, and the page says why.
                  </p>
                </div>
              </div>
            </SettingGroup>
          </>
        }
      >
        <SettingGroup title="Choose a skin">
          <SettingNote>
            <p>
              Every skin works in light and dark, and is checked for readable words with your colour before
              you can use it.
            </p>
          </SettingNote>
          <SettingRow
            field="chosen"
            group
            wide
            help="Choosing one shows it across this page. Nothing changes for anyone until it is saved."
          >
            <SkinCards
              skins={skins}
              saved={saved}
              site={site}
              fromCatalogue={loaderData.fromCatalogue}
              removeForm={removeId}
              onSay={setSaid}
            />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Readability with your colour">
          <SettingNote>
            <p>Checked for the skin you have chosen, in light and dark, before it can be saved.</p>
          </SettingNote>
          <div className="px-3 pb-3">
            <ul className="k-bchecks" aria-live="polite" data-readability={chosen.id}>
              {checks.map((c) => (
                <CheckRow key={c.key} check={c} />
              ))}
            </ul>
          </div>
        </SettingGroup>
      </SettingsForm>
      <div className="k-blive" role="status" aria-live="polite" data-announce="">
        {said}
      </div>
    </div>
  );
}
