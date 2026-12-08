import { useEffect, useMemo, useRef, useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { AddonIcon, AddonLine } from "~/components/addon-parts";
import { secondaryButton } from "~/components/forms";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  onOff,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSelect,
  SettingSwitch,
  SettingsForm,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { type AddonSetting, accessLabels, placeLabels } from "~/config/addons";
import { menuPermission } from "~/config/admin-menu";
import { loadSettings } from "~/config/store.server";
import { rangeInWords } from "~/config/versions";
import type { FrameHandle } from "~/lib/frame";
import { saveAddonSettings, settingsFor, settingsFromForm, switchAddon } from "~/server/addons/admin.server";
import { builtAddon } from "~/server/addons/built.server";
import { requireAddons } from "~/server/addons/guard.server";
import { PRODUCT_VERSION, versionProblem } from "~/server/addons/run.server";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/add-on";

/**
 * One add-on's page (docs/features/add-ons.md): what it adds, what it needs, what it sends off the site, its own
 * settings, and "Check before switching on", where the access it will get is read and confirmed before it goes on.
 * Its own settings are a settings form (docs/features/next-gen-look.md, "A settings form"): each change is listed
 * in words before it is saved, and saved through the configuration model with undo.
 */

type Loaded = Awaited<ReturnType<typeof loader>>;

export const handle: FrameHandle<Loaded | undefined> = {
  title: "Add-on",
  guides: ["ADM-SET-EX-01"],
  frame: {
    title: "label",
    name: (d) => d?.addon.name,
    sub: (d) => (d ? `Add-ons · by ${d.addon.maker}` : undefined),
    trail: (d) => ({ above: [{ label: "Settings", to: "/admin/settings" }], name: d?.addon.name }),
    // Its own settings, when it has any, list their changes in the right panel before they are saved.
    panel: (d) => (d && d.addon.settings.length > 0 ? changesPanel() : undefined),
    panelStarts: "folded",
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.addon.name ?? "Add-on"} | Add-ons | Administration` }];
}

const idOf = (params: { author?: string; name?: string }) => `${params.author}/${params.name}`;

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const built = builtAddon(idOf(params));
  if (!built) throw data("That add-on is not part of this site.", { status: 404 });
  const settings = await loadSettings(services.db, services.siteName);
  const d = built.description;
  return {
    productVersion: PRODUCT_VERSION,
    // Opened from the switch on the Add-ons page: the check is shown straight away.
    check: new URL(request.url).searchParams.get("check") === "1",
    addon: {
      id: d.id,
      name: d.name,
      version: d.version,
      maker: d.author.name,
      makerUrl: d.author.url ?? null,
      licence: d.licence,
      summary: d.summary,
      worksWith: rangeInWords(d.worksWith),
      on: settings.addons.on.includes(d.id),
      problem: versionProblem(d),
      adds: d.adds.map((a, i) => ({
        id: `${i}`,
        what: placeLabels[a.place],
        // Its settings are named once: the place's own words say what they are.
        label: a.place === "settings" ? "" : a.label,
        detail:
          a.place === "page.admin"
            ? `in the menu under ${a.section ?? "Settings"}`
            : a.place === "event" && a.event
              ? EVENT_WORDS[a.event]
              : a.place === "settings"
                ? "on this page"
                : (PLACE_WORDS[a.place] ?? ""),
      })),
      needs: d.needs.map((n) => ({ key: n, label: accessLabels[n] })),
      sends: d.sends.map((s) => ({ ...s, host: new URL(s.address).host })),
      settings: settingsFor(d, settings),
    },
  };
}

/** Where each of the other places shows, in the page's words. */
const PLACE_WORDS: Record<string, string> = {
  report: "in Reports",
  "course.block": "for authors to add to a page in the course builder",
  "course.look": "in the course builder's Look stage",
  email: "listed in Notifications, with its own switch",
};

/** When each event happens, in the page's words. */
const EVENT_WORDS: Record<string, string> = {
  "course.completed": "when someone finishes a course",
  "certificate.issued": "when a certificate is issued",
  "enrolment.created": "when someone is enrolled on a course",
  "person.added": "when a person is added to the site",
  "exam.submitted": "when an exam is handed in",
};

type Line = { label: string; before: string; after: string };
type Result =
  /** Switching it on or off, or undoing that: said above the page. */
  | { stage: "switch"; ok: boolean; message: string; changeId?: string | null }
  /** Saving its settings, or undoing that: said in the form's own bar. */
  | { stage: "form"; ok: boolean; message: string; changeId?: string | null }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | { stage: "preview"; values: Record<string, string>; lines: Line[] };

/** Where a setting is held on the page and sent with the form. */
const keyOf = (s: Pick<AddonSetting, "key">) => `setting.${s.key}`;

/** Each of the add-on's settings, named as it names them, with its value in words for the list of changes. */
function fieldsFor(settings: readonly AddonSetting[]): SettingFields {
  return Object.fromEntries(
    settings.map((s) => [
      keyOf(s),
      { label: s.label, words: s.type === "on-off" ? onOff : (v: string) => v || "Nothing" },
    ]),
  );
}

/** A value as the page holds it: words, with a switch "on" or "". */
const heldValue = (s: AddonSetting, value: unknown) =>
  s.type === "on-off" ? (value === true ? "on" : "") : String(value ?? "");

/** The settings as they stand, as the page holds them. */
const held = (settings: readonly (AddonSetting & { value: unknown })[]) =>
  Object.fromEntries(settings.map((s) => [keyOf(s), heldValue(s, s.value)]));

/** The settings as the form sent them, as the page holds them. */
const sent = (settings: readonly AddonSetting[], form: FormData) =>
  Object.fromEntries(
    settings.map((s) => {
      const raw = form.get(keyOf(s));
      return [keyOf(s), s.type === "on-off" ? (raw === null ? "" : "on") : String(raw ?? "").trim()];
    }),
  );

export async function action({ request, params, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const id = idOf(params);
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
    const stage = form.get("from") === "switch" ? "switch" : "form";
    return data<Result>({ stage, ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  const built = builtAddon(id);
  if (!built) throw data("That add-on is not part of this site.", { status: 404 });
  const settings = await loadSettings(services.db, services.siteName);
  const done = (stage: "switch" | "form", r: Awaited<ReturnType<typeof switchAddon>>) =>
    data<Result>(
      r.ok
        ? { stage, ok: true, message: r.message, changeId: r.changeId }
        : { stage, ok: false, message: r.message },
      { status: r.ok ? 200 : r.status },
    );
  if (intent === "on" || intent === "off")
    return done(
      "switch",
      await switchAddon(
        services.db,
        actor,
        settings,
        { id, on: intent === "on", confirmed: form.get("confirmed") === "yes" },
        services.siteName,
      ),
    );
  if (intent === "apply" || intent === "preview") {
    const d = built.description;
    const asSent = sent(d.settings, form);
    const { values, errors } = settingsFromForm(d, form);
    if (Object.keys(errors).length) {
      // Each mistake under its own setting, without its name again: the row and the list of changes name it.
      const byRow = Object.fromEntries(
        d.settings
          .filter((s) => errors[s.key])
          .map((s) => [keyOf(s), (errors[s.key] as string).replace(`${s.label}: `, "")]),
      );
      return data<Result>({ stage: "errors", values: asSent, errors: byRow }, { status: 400 });
    }
    if (intent === "preview")
      return data<Result>({
        stage: "preview",
        values: asSent,
        lines: describeChanges(fieldsFor(d.settings), held(settingsFor(d, settings)), asSent),
      });
    return done("form", await saveAddonSettings(services.db, actor, settings, id, values, services.siteName));
  }
  return data<Result>({ stage: "switch", ok: false, message: "That could not be done." }, { status: 400 });
}

/** A line of text, a number or a web address, as the add-on's setting asks. */
function AddonField({ type }: { type: AddonSetting["type"] }) {
  const c = useSettingControl();
  return (
    <input
      id={c.id}
      name={c.name}
      className="k-field st-text"
      type={type === "number" ? "number" : type === "web-address" ? "url" : "text"}
      step={type === "number" ? "any" : undefined}
      placeholder={type === "web-address" ? "https://" : undefined}
      maxLength={type === "number" ? undefined : 2000}
      value={c.value}
      aria-describedby={c.describedBy}
      aria-invalid={c.invalid ? true : undefined}
      onChange={(e) => c.set(e.target.value)}
    />
  );
}

/** The add-on's own settings as a settings form. */
function AddonSettings({
  name,
  id,
  settings,
  result,
}: {
  name: string;
  id: string;
  settings: Loaded["addon"]["settings"];
  result: Result | undefined;
}) {
  const fields = useMemo(() => fieldsFor(settings), [settings]);
  const saved = useMemo(() => held(settings), [settings]);
  const draft = useSettingsDraft({
    fields,
    saved,
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "form" ? result : null,
  });
  const said =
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
    <>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo={`/admin/add-ons/${id}`}>
          {settings.map((s) => {
            const v = result.values[keyOf(s)] ?? "";
            // A switch that is off is not sent at all, as the form itself sends it.
            return s.type === "on-off" && v === "" ? null : (
              <input key={s.key} type="hidden" name={keyOf(s)} value={v} />
            );
          })}
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "form" && result.changeId ? { changeId: result.changeId } : null}
      >
        <SettingGroup title="Its settings">
          <SettingNote>
            <p>
              {name}'s own settings. They can be changed whether it is on or off, and each change is listed in
              the change history.
            </p>
          </SettingNote>
          {settings.map((s) => (
            <SettingRow key={s.key} field={keyOf(s)}>
              {s.type === "on-off" ? (
                <SettingSwitch />
              ) : s.type === "choice" ? (
                <SettingSelect options={(s.options ?? []).map((o) => ({ value: o, label: o }))} />
              ) : (
                <AddonField type={s.type} />
              )}
            </SettingRow>
          ))}
        </SettingGroup>
      </SettingsForm>
    </>
  );
}

export default function AddOnPage({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const { addon: a, productVersion } = loaderData;
  const result = actionData as Result | undefined;
  const [checking, setChecking] = useState(loaderData.check && !a.on && !a.problem);
  const sheet = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // Once it is on (or off again) the check has done its work.
  useEffect(() => {
    if (a.on) setChecking(false);
  }, [a.on]);
  // The check takes the focus when it opens, and is brought into view without the page jumping to it.
  useEffect(() => {
    if (!checking) return;
    sheet.current?.focus({ preventScroll: true });
    sheet.current?.scrollIntoView({ block: "nearest" });
  }, [checking]);
  const built = a.adds;

  return (
    <div className="k-page st-page st-page-wide space-y-3" data-addon-page={a.id}>
      {result?.stage === "switch" && (
        <div
          className={`k-note flex flex-wrap items-center justify-between gap-3 ${result.ok ? "k-note-ok" : "k-note-bad"}`}
          data-addon-result={result.ok ? "ok" : "refused"}
        >
          <p role={result.ok ? "status" : "alert"} className="min-w-0">
            {result.message}
            {result.changeId ? " Listed in the change history." : ""}
          </p>
          {result.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="from" value="switch" />
              <input type="hidden" name="changeId" value={result.changeId} />
              <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                Undo
              </button>
            </Form>
          )}
        </div>
      )}

      <section className="pb-1" aria-labelledby="addon-h">
        <div className="k-ao-hero">
          <AddonIcon name={a.name} big />
          <div className="min-w-0">
            <h1 id="addon-h">{a.name}</h1>
            <p className="k-cs mt-1">
              By{" "}
              {a.makerUrl ? (
                <a href={a.makerUrl} className="k-lnk" rel="noreferrer noopener" target="_blank">
                  {a.maker}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                a.maker
              )}{" "}
              · version {a.version} · free to use under the {a.licence} licence
            </p>
            <div className="k-ao-tags mt-2">
              <span className={`k-ao-badge ${a.on ? "k-ao-badge-on" : ""}`} data-addon-state="">
                {a.on ? "Switched on" : "Switched off"}
              </span>
              <span className="k-ao-badge">Works with Kanati LMS {a.worksWith}</span>
            </div>
          </div>
          <div className="k-ao-acts">
            {a.on ? (
              <Form method="post">
                <input type="hidden" name="intent" value="off" />
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  Switch off
                </button>
              </Form>
            ) : (
              <button
                type="button"
                ref={opener}
                className="k-btn k-btn-pri"
                aria-expanded={checking}
                aria-controls="addon-check"
                disabled={Boolean(a.problem)}
                onClick={() => setChecking(true)}
              >
                Switch on
              </button>
            )}
          </div>
        </div>
        {a.problem && (
          <p className="k-ao-alert mt-3" role="note" data-addon-problem="">
            <span aria-hidden="true">!</span>
            <span>
              {a.name} can't be switched on. {a.problem}
            </span>
          </p>
        )}
      </section>

      {!a.on && !a.problem && (
        <section
          className="k-ao-sheet"
          id="addon-check"
          ref={sheet}
          tabIndex={-1}
          hidden={!checking}
          aria-labelledby="addon-check-h"
        >
          <h2 id="addon-check-h">Check before switching on</h2>
          <p className="k-ao-note">
            {a.name} will get this access on this site, and nothing else. It can be switched off again at any
            time, and switching it on is listed in the change history.
          </p>
          <ul className="k-ao-list" data-addon-check="">
            {a.needs.map((n) => (
              <AddonLine key={n.key} mark="needs">
                {n.label}
              </AddonLine>
            ))}
            {built.map((x) => (
              <AddonLine key={x.id} mark="adds">
                {x.label ? `${x.what}: ${x.label}` : x.what}
                {x.detail ? `, ${x.detail}` : ""}
              </AddonLine>
            ))}
            {a.sends.map((s) => (
              <AddonLine
                key={s.address}
                mark="sends"
                note="Leaves this site. Listed in your privacy notice while it is switched on."
              >
                Send {s.what} to {s.to} ({s.host}), {s.when}
              </AddonLine>
            ))}
            {a.needs.length === 0 && a.sends.length === 0 && (
              <AddonLine mark="never">
                It asks for no access to the site's data and sends nothing off the site
              </AddonLine>
            )}
          </ul>
          <Form method="post" className="k-ao-acts">
            <input type="hidden" name="intent" value="on" />
            <input type="hidden" name="confirmed" value="yes" />
            <button
              type="button"
              className="k-btn k-btn-alt"
              onClick={() => {
                setChecking(false);
                opener.current?.focus();
              }}
            >
              Cancel
            </button>
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Switch on {a.name}
            </button>
          </Form>
        </section>
      )}

      <p data-addon-summary="">{a.summary}</p>

      <div className="k-ao-two">
        <SettingGroup title="What it adds">
          <div className="k-skins-body pt-1">
            <ul className="k-ao-list">
              {built.map((x) => (
                <AddonLine
                  key={x.id}
                  mark="adds"
                  note={x.label ? (x.detail ? `${x.what}, ${x.detail}` : x.what) : cap(x.detail)}
                >
                  {x.label || x.what}
                </AddonLine>
              ))}
            </ul>
          </div>
        </SettingGroup>

        <SettingGroup title="What it needs">
          <div className="k-skins-body pt-1">
            <ul className="k-ao-list">
              {a.needs.map((n) => (
                <AddonLine key={n.key} mark="needs">
                  {n.label}
                </AddonLine>
              ))}
              {a.sends.map((s) => (
                <AddonLine key={s.address} mark="sends" note={`${cap(s.what)}, to ${s.to} (${s.host})`}>
                  Send data off this site, {s.when}
                </AddonLine>
              ))}
              <AddonLine
                mark="never"
                note="It can't see exam answers, the audit log, sign-in details, notes or the site's settings, and it can contact nowhere it has not named here"
              >
                Nothing else
              </AddonLine>
            </ul>
          </div>
        </SettingGroup>
      </div>

      {a.settings.length > 0 && (
        <AddonSettings name={a.name} id={a.id} settings={a.settings} result={result} />
      )}

      <p className="k-cs">
        This site runs Kanati LMS {productVersion}. Back to{" "}
        <Link to="/admin/add-ons" className="k-lnk">
          Add-ons
        </Link>
        .
      </p>
    </div>
  );
}

const cap = (text: string) => text.replace(/^./, (c) => c.toUpperCase());
