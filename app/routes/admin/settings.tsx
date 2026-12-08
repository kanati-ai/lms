import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import {
  CertificatePreview,
  Fit,
  FramePreview,
  IdentityPreview,
  previewVars,
  SignInPreview,
  useTheme,
} from "~/components/branding-previews";
import { FocalPoint } from "~/components/focal-point";
import { KIcon } from "~/components/k-icons";
import { PhoneHead } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  onOff,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSwitch,
  SettingsForm,
  SettingText,
  SettingTextArea,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { brandFrame, certificateColours, courseFamily, textOn } from "~/config/accent";
import { ICON_BACKGROUNDS } from "~/config/course-icon-set";
import { sizeWords } from "~/config/course-storage";
import { type SenderSetup, senderStatus, senderWords } from "~/config/email-sender";
import { updateNowFor } from "~/config/kanati-update";
import {
  defaultSettings,
  fieldLabels,
  isStandardColour,
  type Settings,
  type SiteSettingKey,
  siteSettingKeys,
} from "~/config/model";
import { READY_COLOURS } from "~/config/ready-colours";
import { applyChange, loadSettings, previewChange } from "~/config/store.server";
import { integrationsStorageIncluded } from "~/integrations/registry.server";
import type { FrameHandle } from "~/lib/frame";
import { useUntilNextStep } from "~/lib/until-next-step";
import { checkPublishedAddons } from "~/server/addons/published.server";
import { requireStaff } from "~/server/admin.server";
import { MAX_BRANDING_REQUEST_BYTES, storeBrandingFiles } from "~/server/branding-files.server";
import { siteStorageBytes } from "~/server/course-storage.server";
import { DEFAULT_EMAIL_LOGO, emailBrandFor } from "~/server/email/brand";
import { signInEmail } from "~/server/email/templates";
import { readWithin } from "~/server/request-body";
import { servicesContext } from "~/server/services";
import { checkForUpdates, lastCheck, newerThan } from "~/server/updates.server";
import { undoAnyChange } from "~/server/user-types.server";
import pkg from "../../../package.json";
import type { Route } from "./+types/settings";

/**
 * Site and branding (docs/features/branding.md, section 5): every setting of the site's look on one settings form
 * (docs/features/next-gen-look.md, "A settings form"). Each group of rows ends with a live preview of what it
 * changes. Changes are listed in the Changes panel before they are saved; each part of the settings that changes
 * is saved through the configuration model as one entry in the change history, and the page offers Undo.
 */

export const handle: FrameHandle = {
  title: "Site and branding",
  guides: ["ADM-SET-HT-01", "ADM-SET-RF-01", "ADM-RPT-HT-02", "ADM-INS-EX-01"],
  frame: {
    title: "heading",
    sub: () => "Settings",
    actions: () => (
      <Link to="/home" className="k-btn k-btn-alt">
        See it as a learner
      </Link>
    ),
    panel: () => changesPanel(),
    panelStarts: "folded",
  },
};

export function meta() {
  return [{ title: "Site and branding | Administration" }];
}

const KANATI_BLUE = READY_COLOURS[0].colour;
const OWN_RED = ICON_BACKGROUNDS.find((b) => b.id === "red") ?? { from: "#f2544b", to: "#d0261e" };

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "settings.manage");
  return {
    settings: await loadSettings(services.db, services.siteName),
    // What the site's email service can send from, for the sender address's status (app/config/email-sender.ts).
    sender: services.email.setup ?? { from: "", provider: "none" as const, allowed: [] },
    address: services.baseURL.replace(/^https?:\/\//, "").replace(/\/$/, ""),
    baseURL: services.baseURL.replace(/\/$/, ""),
    version: await versionStatus(services.db, services.appVersion),
    hosted: services.installedWith === "hosted",
    // Update now and Go back to the previous version, on a site the Kanati installer built (rule L13).
    updateNow: updateNowFor({
      looksAfterSettings: true,
      hosted: services.installedWith === "hosted",
      baseURL: services.baseURL,
    }),
    goBack: updateNowFor(
      { looksAfterSettings: true, hosted: services.installedWith === "hosted", baseURL: services.baseURL },
      true,
    ),
    // File storage (decision 0085): what the site's files take now, and what a hosting integration knows the plan
    // includes, offered beside the setting.
    storage: {
      usedBytes: await siteStorageBytes(services.db),
      suggested: await integrationsStorageIncluded(Boolean(services.integrations), services.db),
    },
  };
}

/** The version this site runs and what the last daily check found (decision 27). */
async function versionStatus(db: Parameters<typeof lastCheck>[0], appVersion: string) {
  const found = await lastCheck(db);
  const newer = newerThan(appVersion, found?.releases ?? []);
  return {
    running: appVersion === "dev" ? `${pkg.version} (development)` : appVersion,
    checkedAt: found?.checkedAt ?? null,
    problem: found?.problem ?? null,
    newest: newer.versions[0]?.version ?? null,
    urgent: newer.urgent,
  };
}

// ---- The settings as the form sends them ----

/** Settings that are on or off: a switch on the page, "true" or "false" in the values the server works with. */
const SWITCHES = new Set(["faviconFromLogo", "branded", "updateCheck"]);
/** Settings that are whole numbers. */
const NUMBERS = new Set(["pictureX", "pictureY"]);
/** Every setting the page shows, by its name in the form. Anything else in a part is kept as it is stored. */
const ON_PAGE = new Set([
  "name",
  "supportEmail",
  "updateCheck",
  "primaryColour",
  "logoKey",
  "logoAlt",
  "faviconKey",
  "faviconFromLogo",
  "pictureKey",
  "pictureX",
  "pictureY",
  "heading",
  "body",
  "senderName",
  "senderAddress",
  "branded",
  "signerName",
  "signerRole",
  "signatureKey",
  "includedGb",
]);

type Values = Record<string, string>;

/** A setting's value as the form holds it; one not given (the file storage left blank) is empty. */
const asText = (section: object): Values =>
  Object.fromEntries(
    Object.entries(section).map(([f, v]) => [f, typeof v === "string" ? v : v === null ? "" : String(v)]),
  );

/**
 * One part's values from the form. A switch sent is on and one not sent is off; a setting the page does not show
 * (the earlier frame's tint, the earlier menu colour, the words' colour, which follows the main colour) keeps its
 * stored value, so saving the page never changes it.
 */
function formValues(key: SiteSettingKey, form: FormData, stored: Settings): Values {
  const kept = asText(stored[key] as object);
  return Object.fromEntries(
    Object.keys(fieldLabels[key]).map((f) => {
      if (!ON_PAGE.has(f)) return [f, kept[f] ?? ""];
      const v = form.get(f);
      if (SWITCHES.has(f)) return [f, v === "on" || v === "true" ? "true" : "false"];
      return [f, typeof v === "string" ? v : (kept[f] ?? "")];
    }),
  );
}

/** The values as the configuration model takes them: switches as true or false, numbers as numbers. */
const asInput = (values: Values): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(values).map(([f, v]) => [
      f,
      SWITCHES.has(f) || f === "tintFrame"
        ? v === "true"
        : f === "includedGb"
          ? v.trim() === ""
            ? null
            : Number(v.trim())
          : NUMBERS.has(f)
            ? v === ""
              ? Number.NaN
              : Number(v)
            : v,
    ]),
  );

/** The part of a whole email document that is drawn: what is inside its body. */
const emailBodyOf = (html: string) => /<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";

type Errors = Record<string, string>;
/** A mistake found on a setting, under the name the page holds it by (the focal point is one setting there). */
const onPageName = (field: string) => (field === "pictureX" || field === "pictureY" ? "focal" : field);

/**
 * Every part's values from the form, with any pictures stored and the main colour's words chosen for it, and the
 * changes each part would make. Nothing is saved.
 */
async function readForm(
  services: Parameters<typeof storeBrandingFiles>[0],
  actor: Parameters<typeof storeBrandingFiles>[1],
  form: FormData,
) {
  const stored = await loadSettings(services.db, services.siteName);
  const all = {} as Record<SiteSettingKey, Values>;
  const errors: Errors = {};
  for (const key of siteSettingKeys) {
    const values = formValues(key, form, stored);
    const fileErrors = await storeBrandingFiles(services, actor, form, values);
    for (const [f, m] of Object.entries(fileErrors)) errors[f] = m;
    all[key] = values;
  }
  // The main colour: the standard one is kept as the site's default; the words on it are always chosen for it.
  const b = all.branding;
  const colour = (b.primaryColour ?? "").trim().toUpperCase();
  const standard = defaultSettings().branding;
  if (/^#[0-9A-F]{6}$/.test(colour) && isStandardColour(colour)) {
    b.primaryColour = standard.primaryColour;
    b.primaryTextColour = standard.primaryTextColour;
  } else if (/^#[0-9A-F]{6}$/.test(colour)) {
    const on = textOn(colour);
    b.primaryColour = colour;
    b.primaryTextColour = on.colour.toUpperCase();
    if (!on.ok)
      errors.primaryColour =
        "Neither white nor near-black words can be read on this colour. Choose a darker or lighter shade.";
  }
  const changed: SiteSettingKey[] = [];
  for (const key of siteSettingKeys) {
    const preview = await previewChange(services.db, key, asInput(all[key]), services.siteName);
    if (!preview.ok) for (const [f, m] of Object.entries(preview.errors)) errors[onPageName(f)] ??= m;
    else if (preview.changes.length > 0) changed.push(key);
  }
  return { stored, all, errors, changed };
}

/** Every part's values as one list, under their names in the form. */
const flat = (all: Record<SiteSettingKey, Values>): Values =>
  Object.assign({}, ...siteSettingKeys.map((k) => all[k]));

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Values; lines: Line[] }
  | { stage: "errors"; values: Values | null; errors: Errors }
  | { stage: "saved"; changeIds: string[] }
  | { stage: "done"; ok: boolean; message: string }
  | { stage: "checked"; problem: string | null; newest: string | null };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "settings.manage");
  // Refuse oversized uploads (counted as they arrive): every picture at its largest, plus the form, fits within this.
  const form = await readWithin(request, MAX_BRANDING_REQUEST_BYTES, (r) => r.formData());
  if (!form)
    return data<Result>(
      {
        stage: "errors",
        values: null,
        errors: { _: "The pictures are too big. The background can be up to 5 MB and the logo up to 1 MB." },
      },
      { status: 413 },
    );
  const intent = String(form.get("intent") ?? "");

  // Check now, in Version and updates: read the release list at once, whether or not the daily check is on.
  if (intent === "check-updates") {
    const found = await checkForUpdates(services.db, { siteName: services.siteName, manual: true });
    // The list of published add-ons is read with it, as it is each day (docs/features/published-add-ons.md).
    await checkPublishedAddons(services.db, {
      siteName: services.siteName,
      manual: true,
      ...(services.addonList ? { source: services.addonList } : {}),
    });
    const newer = newerThan(services.appVersion, found?.releases ?? []);
    return data<Result>({
      stage: "checked",
      problem: found?.problem ?? null,
      newest: newer.versions[0]?.version ?? null,
    });
  }

  // Undo puts back every part the last save changed, the last saved first.
  if (intent === "undo") {
    const ids = String(form.get("changeId") ?? "")
      .split(",")
      .filter(Boolean)
      .reverse();
    for (const id of ids) {
      const r = await undoAnyChange(services.db, actor, access, id, services.siteName);
      if (!r.ok) return data<Result>({ stage: "done", ok: false, message: r.message }, { status: 409 });
    }
    return data<Result>({
      stage: "done",
      ok: true,
      message: "Undone. Site and branding is back to how it was.",
    });
  }

  const { stored, all, errors, changed } = await readForm(services, actor, form);
  if (Object.keys(errors).length > 0)
    return data<Result>({ stage: "errors", values: flat(all), errors }, { status: 400 });

  if (intent === "apply") {
    const changeIds: string[] = [];
    for (const key of changed) {
      const r = await applyChange(services.db, actor, key, asInput(all[key]), {
        siteName: services.siteName,
      });
      if (!r.ok) {
        const found: Errors = {};
        for (const [f, m] of Object.entries(r.errors)) found[onPageName(f)] ??= m;
        return data<Result>({ stage: "errors", values: flat(all), errors: found }, { status: 400 });
      }
      if (r.changeId) changeIds.push(r.changeId);
    }
    return data<Result>({ stage: "saved", changeIds });
  }

  // Sent before the page's scripts loaded: the page lists what will change, in the same words, before saving.
  const fields = brandingFields(held(flat(siteValues(stored))));
  const lines = describeChanges(fields, held(flat(siteValues(stored))), held(flat(all)));
  return data<Result>({ stage: "preview", values: flat(all), lines });
}

const siteValues = (s: Settings) =>
  Object.fromEntries(siteSettingKeys.map((k) => [k, asText(s[k] as object)])) as Record<
    SiteSettingKey,
    Values
  >;

// ---- The settings as the page holds them, and in words ----

/** The settings as the page holds them: switches "on" or "", the colour as it is shown, the focal point as one. */
function held(v: Values): Values {
  const colour = v.primaryColour ?? "";
  return {
    name: v.name ?? "",
    logoKey: v.logoKey ?? "",
    logoAlt: v.logoAlt ?? "",
    faviconKey: v.faviconKey ?? "",
    faviconFromLogo: v.faviconFromLogo === "true" ? "on" : "",
    primaryColour: isStandardColour(colour) ? KANATI_BLUE : colour.toUpperCase(),
    heading: v.heading ?? "",
    body: v.body ?? "",
    pictureKey: v.pictureKey ?? "",
    focal: `${v.pictureX ?? 50},${v.pictureY ?? 50}`,
    senderName: v.senderName ?? "",
    senderAddress: v.senderAddress ?? "",
    branded: v.branded === "true" ? "on" : "",
    supportEmail: v.supportEmail ?? "",
    signerName: v.signerName ?? "",
    signerRole: v.signerRole ?? "",
    signatureKey: v.signatureKey ?? "",
    updateCheck: v.updateCheck === "false" ? "" : "on",
    includedGb: v.includedGb ?? "",
  };
}

const colourName = (value: string) => {
  if (isStandardColour(value)) return `Kanati blue (${KANATI_BLUE})`;
  const ready = READY_COLOURS.find((c) => c.colour === value.toUpperCase());
  return ready ? `${ready.name} (${ready.colour})` : value.toUpperCase();
};

/** A picture in words: none, the one saved now, a file just chosen (held as "new:" and its name), or a new one. */
const picture =
  (stored: string, noun: string, none: string) =>
  (v: string): string =>
    !v
      ? none
      : v.startsWith("new:")
        ? `${v.slice(4)}, a new ${noun}`
        : v === stored
          ? `The ${noun} saved now`
          : `A new ${noun}`;

const blank = (v: string) => v.trim() || "Blank";

/** Each setting's name on its row and its value in words, for the Changes panel and the changes to check. */
function brandingFields(saved: Values): SettingFields {
  const focal = (v: string) => {
    const [x, y] = v.split(",");
    return `${x}% across, ${y}% down`;
  };
  return {
    name: { label: "Site name", words: blank },
    logoKey: { label: "Logo", words: picture(saved.logoKey ?? "", "logo", "No logo") },
    logoAlt: { label: "Logo description", words: blank },
    faviconKey: {
      label: "Browser tab icon",
      words: picture(saved.faviconKey ?? "", "browser tab icon", "The Kanati mark"),
    },
    faviconFromLogo: { label: "Use the logo as the browser tab icon", words: onOff },
    primaryColour: { label: "Main colour", words: colourName },
    heading: { label: "Welcome heading", words: blank },
    body: { label: "Welcome text", words: blank },
    pictureKey: {
      label: "Background picture",
      words: picture(saved.pictureKey ?? "", "background picture", "No picture"),
    },
    focal: { label: "Focal point", words: focal },
    senderName: { label: "Sender name", words: (v) => v.trim() || "Blank (the site name)" },
    senderAddress: { label: "Sender address", words: (v) => v.trim() || "Blank (the site's own address)" },
    branded: { label: "Logo and colour in emails", words: onOff },
    supportEmail: { label: "Support email", words: blank },
    signerName: { label: "Signed by", words: (v) => v.trim() || "Blank (no signature)" },
    signerRole: { label: "Their role", words: blank },
    signatureKey: {
      label: "Signature",
      words: picture(saved.signatureKey ?? "", "signature", "No signature"),
    },
    updateCheck: { label: "Check for new versions", words: onOff },
    includedGb: {
      label: "File storage your hosting plan includes",
      words: (v) => (v.trim() ? `${v.trim()} GB` : "Blank (not given)"),
    },
  };
}

// ---- The page's own controls ----

/** When the site last looked for a new version, and why the last look failed if it did. */
const versionHint = (v: { checkedAt: string | null; problem: string | null }) =>
  !v.checkedAt
    ? "The site looks once a day while checking is on."
    : `${v.problem ? `${v.problem} ` : ""}Last checked ${new Date(v.checkedAt).toLocaleString("en-GB", {
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      })}.`;

/** A group's preview: a drawing of what its settings change, hidden from screen readers (the rows say it). */
function Preview({ label = "Preview", children }: { label?: string; children: ReactNode }) {
  return (
    <div className="st-prev">
      <p className="st-prev-t">{label}</p>
      {children}
    </div>
  );
}

/**
 * A picture: a small picture of what is there, Add or Replace (a file choice, sent with the form) and Remove. A file
 * chosen is held as "new:" and its name until it is saved, when it is stored and replaced by its own key.
 */
function PictureControl({
  input,
  accept,
  noun,
  stored,
  wide,
  onPick,
  removed,
}: {
  input: string;
  accept: string;
  noun: string;
  stored: string;
  wide?: boolean;
  /** The picture chosen, to show in the previews before it is saved. */
  onPick: (url: string | null) => void;
  /** Said once the picture is taken away. */
  removed: () => void;
}) {
  const c = useSettingControl();
  const file = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const fresh = c.value.startsWith("new:");
  // Put back, Discard or a save leaves no file just chosen: the file choice is emptied so it is not sent again.
  useEffect(() => {
    if (!fresh && file.current?.value) file.current.value = "";
  }, [fresh]);
  const shown = fresh ? chosen : c.value ? `/files/${c.value}` : null;
  const has = Boolean(shown);
  return (
    <span className="k-bpic" data-picture-setting={c.name}>
      <span className={`k-bthumb ${wide ? "wide" : ""}`} aria-hidden="true">
        {shown ? <img src={shown} alt="" /> : <span>None</span>}
      </span>
      {/* What is stored now, or nothing once it is taken away; a file chosen takes its place when it is saved. */}
      <input type="hidden" name={c.name} value={fresh ? stored : c.value} />
      <label className="k-btn k-btn-alt k-btn-sm k-upload">
        <input
          ref={file}
          id={c.id}
          type="file"
          name={input}
          accept={accept}
          className="sr-only"
          aria-describedby={c.describedBy}
          aria-invalid={c.invalid ? true : undefined}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            const url = f ? URL.createObjectURL(f) : null;
            setChosen(url);
            onPick(url);
            c.set(f ? `new:${f.name}` : stored);
          }}
        />
        {has ? "Replace" : "Add"}
        <span className="sr-only"> {has ? `the ${noun}` : `a ${noun}`}</span>
      </label>
      {has && (
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          onClick={() => {
            onPick(null);
            c.set("");
            removed();
          }}
        >
          Remove<span className="sr-only"> the {noun}</span>
        </button>
      )}
    </span>
  );
}

/** The main colour: the ready-made colours, a picker, the colour code and Reset to default. */
function ColourControl({ onPick }: { onPick: (words: string) => void }) {
  const c = useSettingControl();
  const [typed, setTyped] = useState(c.value);
  // Put back, Discard or a ready-made colour: the colour code shows the colour held.
  useEffect(() => {
    setTyped((t) => {
      const full = t.startsWith("#") ? t : `#${t}`;
      return full.toUpperCase() === c.value ? t : c.value;
    });
  }, [c.value]);
  const standard = isStandardColour(c.value);
  const pick = (colour: string, words: string) => {
    c.set(colour);
    setTyped(colour);
    onPick(words);
  };
  return (
    <span className="k-bcolour-ctl">
      <fieldset className="k-chips k-bswatches">
        <legend className="sr-only">Ready-made colours</legend>
        {READY_COLOURS.map((r) => {
          const on = r.colour === KANATI_BLUE ? standard : c.value === r.colour;
          return (
            <button
              key={r.colour}
              type="button"
              className="k-chip k-bswatch"
              aria-pressed={on}
              data-ready-colour={r.name}
              onClick={() =>
                pick(r.colour, `${r.name} chosen. The previews show it; it is listed under Changes.`)
              }
            >
              {/* Chosen, the button fills as a pressed chip does: the dot keeps a ring in the button's own words
                  colour and takes a tick in the colour that reads on it, so it never disappears. */}
              <i style={{ background: r.colour, color: textOn(r.colour).colour }} aria-hidden="true">
                {on && <KIcon name="tick" size={16} />}
              </i>
              {r.name}
            </button>
          );
        })}
      </fieldset>
      <span className="k-bcolours">
        <input
          type="color"
          className="k-bcolour"
          aria-label="Pick the main colour"
          value={/^#[0-9A-F]{6}$/.test(c.value) ? c.value.toLowerCase() : KANATI_BLUE.toLowerCase()}
          onChange={(e) => pick(e.currentTarget.value.toUpperCase(), "")}
        />
        <input
          id={c.id}
          name="primaryColour"
          type="text"
          inputMode="text"
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          value={typed}
          onChange={(e) => {
            const t = e.currentTarget.value.trim().toUpperCase();
            setTyped(t);
            // A code that is not a colour yet is held as typed, so saving it is refused with the reason.
            const full = t.startsWith("#") ? t : `#${t}`;
            c.set(/^#[0-9A-F]{6}$/.test(full) ? full : t);
          }}
          aria-describedby={c.describedBy}
          aria-invalid={c.invalid ? true : undefined}
          className="k-field k-bhex"
        />
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          disabled={standard}
          onClick={() => pick(KANATI_BLUE, "The Kanati blue is back. It is listed under Changes.")}
        >
          Reset to default
        </button>
      </span>
    </span>
  );
}

/** The picture's focal point: where it stays in view, held as "across,down". */
function FocalControl({ image }: { image: string | null }) {
  const c = useSettingControl();
  const [x, y] = c.value.split(",").map(Number) as [number, number];
  return (
    <FocalPoint
      image={image}
      x={x}
      y={y}
      nameX="pictureX"
      nameY="pictureY"
      labelledBy={c.labelId}
      describedBy={c.describedBy}
      onChange={(nx, ny) => c.set(`${nx},${ny}`)}
    />
  );
}

/** The file storage the hosting plan includes, in GB, with the figure a hosting integration knows as one button. */
function StorageControl({ suggested }: { suggested: number | null }) {
  const c = useSettingControl();
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      <input
        id={c.id}
        name={c.name}
        className="k-field st-text"
        inputMode="decimal"
        value={c.value}
        placeholder="For example, 10"
        aria-describedby={c.describedBy}
        aria-invalid={c.invalid ? true : undefined}
        onChange={(e) => c.set(e.target.value)}
      />
      {suggested !== null && c.value !== String(suggested) && (
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          data-storage-suggest=""
          onClick={() => c.set(String(suggested))}
        >
          Use {suggested} GB
        </button>
      )}
    </span>
  );
}

function Check({ id, ratio, least, text }: { id: string; ratio: number; least: number; text: string }) {
  const ok = ratio >= least;
  return (
    <li className={`k-bck ${ok ? "ok" : "no"}`} id={id} data-check={ok ? "pass" : "fail"}>
      <span className="k-bckm" aria-hidden="true">
        {ok ? "✓" : "!"}
      </span>
      <span className="k-bckt">{text}</span>
      <b>{ratio.toFixed(1)} to 1</b>
      <span className="sr-only">{ok ? ", passes" : ", fails"}</span>
    </li>
  );
}

// ---- The page ----

export default function SettingsPage({ loaderData, actionData }: Route.ComponentProps) {
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const theme = useTheme();
  const settings = loaderData.settings;
  const saved = useMemo(() => held(flat(siteValues(settings))), [settings]);
  const fields = useMemo(() => brandingFields(saved), [saved]);
  const draft = useSettingsDraft({
    fields,
    saved,
    // Drawn again after the form was sent before scripts loaded: the form holds what was sent.
    start:
      (result?.stage === "errors" && result.values) || result?.stage === "preview"
        ? held(result.values as Values)
        : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  const v = draft.values;
  const [said, setSaid] = useState("");
  const clearSaid = useCallback(() => setSaid(""), []);
  const [chosen, setChosen] = useState<Record<string, string | null>>({});
  const pick = (field: string) => (url: string | null) => setChosen((c) => ({ ...c, [field]: url }));
  const shown = (field: string) => {
    const value = v[field] ?? "";
    return value.startsWith("new:") ? (chosen[field] ?? null) : value ? `/files/${value}` : null;
  };

  // What was just done stays on screen until the person moves on (WCAG 2.2.1).
  useUntilNextStep(Boolean(said), clearSaid);

  // What the previews show, from the settings as they stand on the page.
  const name = v.name ?? "";
  const logo = shown("logoKey");
  const icon = shown("faviconKey") ?? (v.faviconFromLogo === "on" ? logo : null);
  const bg = shown("pictureKey");
  const signature = shown("signatureKey");
  const colour = v.primaryColour ?? KANATI_BLUE;
  // A colour code still being typed is not a colour yet: the previews keep the Kanati blue meanwhile.
  const isColour = /^#[0-9A-F]{6}$/.test(colour);
  const on = textOn(isColour ? colour : KANATI_BLUE);
  const usable = isColour && on.ok ? colour : KANATI_BLUE;
  const usableOn = on.ok ? on.colour : "#ffffff";
  const vars = previewVars(usable, usableOn, theme);
  const checks = on.ok ? brandFrame(usable, usableOn).checks : null;
  const family = courseFamily(usable);
  const cert = certificateColours({ primaryColour: usable, primaryTextColour: usableOn });
  const [fx, fy] = (v.focal ?? "50,50").split(",").map(Number) as [number, number];
  const sender = loaderData.sender as SenderSetup;
  const senderName = v.senderName ?? "";
  const status = senderStatus(v.senderAddress ?? "", sender);
  const branded = v.branded === "on";
  const brand = emailBrandFor(
    {
      site: { ...settings.site, name: name || "Your academy" },
      branding: { ...settings.branding, primaryColour: usable, primaryTextColour: usableOn },
      emailLook: { ...settings.emailLook, branded },
    },
    loaderData.baseURL,
  );
  const email = signInEmail({
    to: "ben@example.org",
    url: `${loaderData.baseURL}/`,
    siteName: name || "Your academy",
    minutes: settings.sessions.linkMinutes,
    template: settings.notifications.signIn,
    brand: {
      ...brand,
      logoUrl: logo
        ? logo.startsWith("/")
          ? `${loaderData.baseURL}${logo}`
          : logo
        : `${loaderData.baseURL}${DEFAULT_EMAIL_LOGO}`,
      logoAlt: logo ? brand.logoAlt : "Kanati LMS",
    },
  });

  const message =
    result?.stage === "saved"
      ? {
          ok: true,
          message:
            result.changeIds.length > 0 ? (
              <>
                Site and branding saved. Everyone sees it the next time a page opens. It is in the{" "}
                <Link to="/admin/history">change history</Link>.
              </>
            ) : (
              "Nothing had changed, so nothing was saved."
            ),
        }
      : result?.stage === "done"
        ? { ok: result.ok, message: result.message }
        : null;

  return (
    <div className="k-page st-page">
      <PhoneHead title="Site and branding">
        <Link to="/home" className="k-btn k-btn-alt">
          See it as a learner
        </Link>
      </PhoneHead>
      <p className="st-lead">
        How the site looks to everyone: its name and logo, its colour, the sign-in page, its emails and its
        certificates. Each group ends with a preview that changes as you do.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/settings">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        encType="multipart/form-data"
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={message}
        undo={
          result?.stage === "saved" && result.changeIds.length > 0
            ? { changeId: result.changeIds.join(",") }
            : null
        }
        after={
          <Form method="post" id="check-updates">
            <input type="hidden" name="intent" value="check-updates" />
          </Form>
        }
      >
        <SettingGroup id="sec-identity-h" title="Name and logo">
          <SettingNote>
            <p>Shown in the menu, the browser tab, emails and certificates.</p>
          </SettingNote>
          <SettingRow field="name" help="What people see at the top of the menu.">
            <SettingText />
          </SettingRow>
          <SettingRow label="Web address" help="Set when the site was installed.">
            <span className="font-semibold" data-web-address="">
              {loaderData.address}
            </span>
          </SettingRow>
          <SettingRow field="logoKey" help="Square works best. PNG, JPEG or WebP, up to 1 MB.">
            <PictureControl
              input="logo"
              accept="image/png,image/jpeg,image/webp"
              noun="logo"
              stored={saved.logoKey ?? ""}
              onPick={pick("logoKey")}
              removed={() => setSaid("Logo removed. The menu shows the site name with the Kanati mark.")}
            />
          </SettingRow>
          <SettingRow
            field="logoAlt"
            help="What the logo says or shows, read aloud by screen readers. Usually the organisation's name."
          >
            <SettingText />
          </SettingRow>
          <SettingRow
            field="faviconKey"
            help="A square PNG from 32 to 1,024 pixels (180 or more looks best on phones), up to 200 KB."
          >
            <PictureControl
              input="favicon"
              accept="image/png"
              noun="browser tab icon"
              stored={saved.faviconKey ?? ""}
              onPick={pick("faviconKey")}
              removed={() => setSaid("Browser tab icon removed.")}
            />
          </SettingRow>
          <SettingRow
            field="faviconFromLogo"
            help="Used when there is no browser tab icon of its own. Otherwise the Kanati mark is used."
          >
            <SettingSwitch />
          </SettingRow>
          <Preview>
            <IdentityPreview name={name} logo={logo} icon={icon} />
          </Preview>
        </SettingGroup>

        <SettingGroup id="sec-colour-h" title="Colour">
          <SettingNote>
            <p>
              One main colour. It fills the main buttons, colours links, icons and the icon of the place you
              are in the menu, colours courses that have none of their own, and faintly tints the side menu.
              The top bar and the page stay neutral. Each shade is checked before it is used.
            </p>
          </SettingNote>
          <SettingRow
            field="primaryColour"
            wide
            help={
              <span data-colour-words="">
                {!isColour
                  ? "Type a colour code of six digits, such as #1D6B4C."
                  : on.ok
                    ? `${on.name} words on it, ${on.ratio.toFixed(1)} to 1. Choose a ready-made colour or type any colour code.`
                    : "No readable text colour."}
              </span>
            }
          >
            <ColourControl onPick={setSaid} />
          </SettingRow>
          <SettingRow label="Readability" help="WCAG 2.2 AA: 4.5 to 1 for words, 3 to 1 for icons." wide>
            <ul className="k-bchecks" aria-live="polite" data-readability="">
              {!isColour ? null : !on.ok || !checks ? (
                <Check
                  id="check-button"
                  ratio={on.ratio}
                  least={4.5}
                  text="Neither white nor near-black words are readable on this colour. Choose a darker or lighter shade."
                />
              ) : (
                <>
                  <Check id="check-button" ratio={on.ratio} least={4.5} text="Words on buttons" />
                  <Check
                    id="check-links"
                    ratio={checks.links}
                    least={4.5}
                    text="Links and coloured words, light and dark"
                  />
                  <Check id="check-icons" ratio={checks.icons} least={3} text="Icons, light and dark" />
                </>
              )}
            </ul>
          </SettingRow>
          <SettingRow
            label="Courses without a colour of their own"
            help="Use the main colour and two neighbours. Courses given their own colour keep it."
          >
            <span className="k-bfams" aria-hidden="true" data-family="">
              {family.map((f) => (
                <i key={f.from} style={{ background: `linear-gradient(180deg, ${f.from}, ${f.to})` }} />
              ))}
              {/* A course given its own colour keeps it: the built-in red, set a little apart. */}
              <i
                className="own"
                style={{ background: `linear-gradient(180deg, ${OWN_RED.from}, ${OWN_RED.to})` }}
              />
            </span>
          </SettingRow>
          <Preview>
            <FramePreview vars={vars} name={name} logo={logo} />
          </Preview>
        </SettingGroup>

        <SettingGroup id="sec-signin-h" title="Sign-in page">
          <SettingNote>
            <p>
              The welcome card sits over your picture. Nothing is written straight onto the picture, so any
              picture keeps the words readable; in dark mode it is dimmed.
            </p>
          </SettingNote>
          <SettingRow field="heading">
            <SettingText />
          </SettingRow>
          <SettingRow field="body" help="A sentence or two under the heading." wide>
            <SettingTextArea rows={3} />
          </SettingRow>
          <SettingRow
            field="pictureKey"
            help="Landscape, at least 1,200 pixels across (2,000 or more looks best), up to 5 MB. Without one, the welcome card sits on a plain background."
          >
            <PictureControl
              input="picture"
              accept="image/png,image/jpeg,image/webp"
              noun="background picture"
              stored={saved.pictureKey ?? ""}
              wide
              onPick={pick("pictureKey")}
              removed={() => setSaid("Picture removed. The welcome card sits on a plain background instead.")}
            />
          </SettingRow>
          <SettingRow
            field="focal"
            group
            wide
            help="The part of the picture that stays in view on every screen. Click or drag on the picture, or use the arrow keys."
          >
            <FocalControl image={bg} />
          </SettingRow>
          <Preview label="Preview: computer and phone">
            <SignInPreview
              vars={vars}
              picture={bg}
              x={fx}
              y={fy}
              name={name}
              logo={logo}
              heading={v.heading ?? ""}
            />
          </Preview>
        </SettingGroup>

        <SettingGroup title="Emails">
          <SettingNote>
            <p>
              Sign-in links, welcomes, reminders and certificates, with your logo and colour, under your
              sender name.
            </p>
          </SettingNote>
          <SettingRow
            field="senderName"
            help="Shown in people's inboxes. Leave it blank to use the site name."
          >
            <SettingText />
          </SettingRow>
          <SettingRow
            field="senderAddress"
            help={
              <span
                data-sender-status={status.state}
                className={
                  status.state === "unconfirmed"
                    ? "text-(--warn)"
                    : status.state === "invalid"
                      ? "text-(--badt)"
                      : ""
                }
                aria-live="polite"
              >
                {senderWords(status, sender)}
              </span>
            }
          >
            <SettingText />
          </SettingRow>
          <SettingRow field="branded" help="Off sends plain emails with a coloured button.">
            <SettingSwitch />
          </SettingRow>
          <SettingRow field="supportEmail" help="Replies to the site's emails go here.">
            <SettingText />
          </SettingRow>
          <Preview label="Preview: the sign-in email">
            <Fit width={560} height={560} label="email">
              <div className="k-bmail" aria-hidden="true">
                <div className="k-bmail-head">
                  <span className="k-bmail-av">
                    {logo && branded ? <img src={logo} alt="" /> : (senderName || name || "Y").charAt(0)}
                  </span>
                  <div className="k-bmail-from">
                    <b>{senderName.trim() || name || "Your academy"}</b>
                    <span>
                      {status.state === "confirmed"
                        ? status.address
                        : sender.from || "the site's own address"}
                    </span>
                    <span>To: Ben Carter</span>
                  </div>
                </div>
                <div className="k-bmail-subj">{email.subject}</div>
                <div
                  className="k-bmail-paper"
                  inert
                  data-email-preview=""
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: the email the site would send, built by its own templates, which escape every value
                  dangerouslySetInnerHTML={{ __html: emailBodyOf(email.html) }}
                />
              </div>
            </Fit>
          </Preview>
        </SettingGroup>

        <SettingGroup title="Certificates">
          <SettingNote>
            <p>
              Every certificate carries your logo, colour and a check code. Add who signs them. A certificate
              is drawn each time it is downloaded, so a change here also changes certificates already issued.
              The rest of its wording is fixed.
            </p>
          </SettingNote>
          <SettingRow field="signerName" help="Leave it blank for no signature.">
            <SettingText />
          </SettingRow>
          <SettingRow field="signerRole">
            <SettingText />
          </SettingRow>
          <SettingRow
            field="signatureKey"
            help="A picture of the signature on a plain or see-through background: a PNG or JPEG at least 200 pixels across, up to 1 MB."
          >
            <PictureControl
              input="signature"
              accept="image/png,image/jpeg"
              noun="signature"
              stored={saved.signatureKey ?? ""}
              wide
              onPick={pick("signatureKey")}
              removed={() => setSaid("Signature removed. Certificates show the name and role only.")}
            />
          </SettingRow>
          <Preview label="Preview: a certificate">
            <CertificatePreview
              name={name || "Your academy"}
              logo={logo}
              band={cert.band}
              words={cert.words}
              signer={v.signerName ?? ""}
              role={v.signerRole ?? ""}
              signature={signature}
            />
          </Preview>
        </SettingGroup>

        {/* The course builder's storage bar links here for administrators (decision 0085). */}
        <SettingGroup id="sec-storage" title="File storage">
          <SettingNote>
            <p>
              The site's files take {sizeWords(loaderData.storage.usedBytes)} now: course files and packages,
              sources, review attachments, learners' evidence and add-ons' files. Say how much your hosting
              plan includes, and course designers see in the course builder how much of it their course uses
              and how much is left.
            </p>
          </SettingNote>
          <SettingRow
            field="includedGb"
            help={
              loaderData.storage.suggested
                ? `In GB. ${loaderData.storage.suggested.from} includes ${loaderData.storage.suggested.gb} GB of file storage before it charges for more, as Hosting costs reads it. Leave it blank if you don't know.`
                : "In GB, as your hosting provider's plan gives it. Leave it blank if you don't know."
            }
          >
            <StorageControl suggested={loaderData.storage.suggested?.gb ?? null} />
          </SettingRow>
        </SettingGroup>

        {/* The dashboard's "Version and updates" link points here (app/components/dash-needs.tsx). */}
        <SettingGroup id="sec-updates" title="Version and updates">
          <SettingNote>
            <p>
              Which version of Kanati LMS this site runs, and whether it looks for new ones. The check reads a
              public list of releases once a day, and the list of published add-ons with it. It sends nothing
              about this site's people or settings.
            </p>
          </SettingNote>
          <SettingRow label="This site runs" help="Shown at the foot of every page too.">
            <span className="font-semibold">Kanati LMS {loaderData.version.running}</span>
          </SettingRow>
          <SettingRow label="Newest version" help={versionHint(loaderData.version)}>
            <span className="flex flex-wrap items-center justify-end gap-3">
              <span className="font-semibold" data-newest-version="">
                {loaderData.version.newest
                  ? `${loaderData.version.newest} is available${loaderData.version.urgent ? ", with an urgent security fix" : ""}`
                  : loaderData.version.checkedAt
                    ? "This site is up to date"
                    : "Not checked yet"}
              </span>
              {/* It sends a form of its own, below the settings, so it never sends the settings. */}
              <button
                type="submit"
                form="check-updates"
                formNoValidate
                disabled={busy}
                className="k-btn k-btn-alt k-btn-sm"
              >
                Check now
              </button>
            </span>
          </SettingRow>
          {result?.stage === "checked" && (
            <p role="status" className={`k-note ${result.problem ? "k-note-bad" : "k-note-ok"} st-prev-note`}>
              {result.problem
                ? `Checked just now, but ${result.problem.charAt(0).toLowerCase()}${result.problem.slice(1)} Try again later.`
                : result.newest
                  ? `Checked just now: ${result.newest} is available. It is on the dashboard under Actions.`
                  : "Checked just now: this site is up to date."}
            </p>
          )}
          {loaderData.updateNow && loaderData.version.newest && (
            <SettingRow
              label="Updating"
              help="Opens Kanati's update page in a new tab: sign in, connect your hosting again, and Kanati backs up, updates and checks the site, then withdraws its access."
            >
              <a
                href={loaderData.updateNow}
                target="_blank"
                rel="noreferrer"
                className="k-btn k-btn-pri k-btn-sm inline-flex min-h-11 items-center"
              >
                Update now
                <span className="sr-only"> (opens Kanati's update page in a new tab)</span>
              </a>
            </SettingRow>
          )}
          {loaderData.goBack && (
            <SettingRow
              label="Going back"
              help="After an update made from Update now, Kanati can put the version before it back. Your data stays as it is."
            >
              <a
                href={loaderData.goBack}
                target="_blank"
                rel="noreferrer"
                className="k-btn k-btn-alt k-btn-sm inline-flex min-h-11 items-center"
              >
                Go back to the previous version
                <span className="sr-only"> (opens Kanati's update page in a new tab)</span>
              </a>
            </SettingRow>
          )}
          <SettingRow
            field="updateCheck"
            help="Once a day. When a newer version is released, it appears on the dashboard under Actions."
          >
            <SettingSwitch />
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
      <div className="k-blive" role="status" aria-live="polite" data-announce="">
        {said}
      </div>
    </div>
  );
}
