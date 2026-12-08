import { useMemo } from "react";
import { data, Form, Link, useActionData, useNavigation } from "react-router";
import { ViewTabs } from "~/components/admin-list";
import { input } from "~/components/forms";
import { KIcon, PhoneHead } from "~/components/kanati";
import { Popup, PopupActions, useRefusalInPopup } from "~/components/popup";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  onOff,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSwitch,
  type SettingsDraft,
  SettingsForm,
  SettingText,
  SettingTextArea,
  useSettingsDraft,
} from "~/components/settings-form";
import { describeUserTypesChange } from "~/config/model";
import {
  type CustomType,
  isPermission,
  offeredUserTypes,
  type Permission,
  permissionLabels,
  permissions,
  shownPermissions,
} from "~/config/permissions";
import { applyChange, loadSettings, previewChange } from "~/config/store.server";
import { user } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { servicesContext } from "~/server/services";
import { newTypeKey, saveUserTypes, undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/people-settings";

// People settings in the settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form"):
// what each of the organisation's own user types can do, the demonstration site and the welcome email are held on
// the page and listed in the Changes panel before they are saved; each saves through its own place in the
// configuration model, with the change history and Undo. The organisation's own user types are a list: adding,
// renaming and deleting one are actions of their own, as before.

/** Import and Add person, as on the People list: the page's main actions, in the top bar. */
function PeopleActions() {
  return (
    <>
      <Link to="/admin/people/import" className="k-btn k-btn-alt">
        <KIcon name="upload" size={16} />
        Import<span className="sr-only"> from a spreadsheet</span>
      </Link>
      <Link to="/admin/people?add=1" className="k-btn k-btn-pri">
        <KIcon name="plus" size={16} />
        Add person
      </Link>
    </>
  );
}

// The People area's second view: the top bar names People, says this is its settings and keeps its actions.
export const handle: FrameHandle = {
  title: "People",
  guides: ["ADM-PEO-RF-02", "ADM-PEO-HT-11", "ADM-PEO-EX-02"],
  frame: {
    title: "heading",
    sub: () => "People settings",
    actions: () => <PeopleActions />,
    trail: () => ({ name: "People settings" }),
    panel: () => changesPanel(),
    panelStarts: "folded",
  },
};

export function meta() {
  return [{ title: "People settings | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { access, user: me } = await requireStaff(services, request, "people.manage");
  const settings = await loadSettings(services.db, services.siteName);
  const rows = await services.db.select({ role: user.role }).from(user);
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.role ?? "learner"] = (counts[r.role ?? "learner"] ?? 0) + 1;
  const types = offeredUserTypes(access.custom, settings.demo.on);
  const known = new Set(types.map((t) => t.key));
  // Anyone whose stored type is unknown counts as a learner, as they are treated.
  for (const [role, n] of Object.entries(counts))
    if (!known.has(role)) counts.learner = (counts.learner ?? 0) + n;
  return {
    types: types.map((t) => ({ ...t, people: counts[t.key] ?? 0 })),
    custom: access.custom,
    // The rows of the table: the Integrations package's permissions only where the hosting switches it on.
    shown: shownPermissions(Boolean(services.integrations)),
    welcome: settings.welcomeEmail,
    // The demonstration site switch (docs/features/demo-site.md), for those who can change settings.
    demo: me.permissions.includes("settings.manage") && !me.demo ? { on: settings.demo.on } : null,
    sample: {
      name: "Sam Sample",
      firstName: "Sam",
      site: settings.site.name,
      signInLink: new URL("/", services.baseURL).toString(),
    },
  };
}

type Held = Record<string, string>;
type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "saved"; message: string; changeIds: string[] }
  | { stage: "errors"; values: Held; errors: Record<string, string> }
  | { stage: "preview"; values: Held; lines: Line[] }
  | { stage: "done"; ok: boolean; message: string; changeId?: string | null; intent: string };

/** The key a user type's permission is held under on the page; the form sends each type's as `p:<type>`. */
const permKey = (type: string, p: Permission) => `perm:${type}:${p}`;

/** The page's settings: each one's name and its value in words. */
function fieldsFor(custom: CustomType[], shown: readonly Permission[], demo: boolean): SettingFields {
  return {
    ...Object.fromEntries(
      custom.flatMap((t) =>
        shown.map((p) => [permKey(t.key, p), { label: `${t.label}: ${permissionLabels[p]}`, words: onOff }]),
      ),
    ),
    ...(demo ? { demo: { label: "Demonstration site", words: onOff } } : {}),
    welcomeSubject: { label: "Subject", inChanges: "Welcome email: subject" },
    welcomeBody: { label: "Text", inChanges: "Welcome email: text", words: shorten },
  };
}

/** Several lines of text in the list of changes: its start, on one line. */
function shorten(v: string) {
  const line = v.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 80)}…` : line || "Nothing";
}

/** The settings as the page holds them: every value as words. */
function held(
  custom: CustomType[],
  shown: readonly Permission[],
  demo: boolean | null,
  email: { subject: string; body: string },
): Held {
  return {
    ...Object.fromEntries(
      custom.flatMap((t) => shown.map((p) => [permKey(t.key, p), t.permissions.includes(p) ? "on" : ""])),
    ),
    ...(demo === null ? {} : { demo: demo ? "on" : "" }),
    welcomeSubject: email.subject,
    welcomeBody: email.body,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access, user: me } = await requireStaff(services, request, "people.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const done = (r: Omit<Extract<Result, { stage: "done" }>, "stage" | "intent">, status = 200) =>
    data<Result>({ stage: "done", intent, ...r }, { status });
  const current = access.custom;
  const shown = shownPermissions(Boolean(services.integrations));
  // Changing what user types may do asks for fresh proof of who is doing it (ASVS 4.0.3 V4.3.3).
  if (["create", "edit", "delete", "apply", "matrix"].includes(intent))
    await requireFreshProof(services, request, "/admin/people/settings");

  if (intent === "undo") {
    // A save can have changed more than one part; Undo puts each back, the last saved first.
    const ids = String(form.get("changeId") ?? "")
      .split(",")
      .filter(Boolean)
      .reverse();
    let r: { ok: boolean; message: string } = { ok: false, message: "That change could not be found." };
    for (const id of ids) {
      r = await undoAnyChange(services.db, actor, access, id, services.siteName);
      if (!r.ok) break;
    }
    return done(r, r.ok ? 200 : 409);
  }

  // Adding, renaming and deleting one of the organisation's own user types: actions of their own.
  if (intent === "create" || intent === "edit" || intent === "delete") {
    const key = String(form.get("key") ?? "");
    const label = String(form.get("label") ?? "");
    const description = String(form.get("description") ?? "");
    if (intent === "edit" && !current.some((t) => t.key === key))
      return done({ ok: false, message: "That user type could not be found." }, 404);
    const next =
      intent === "create"
        ? [...current, { key: newTypeKey(), label, description, permissions: [] }]
        : intent === "edit"
          ? current.map((t) => (t.key === key ? { ...t, label, description } : t))
          : current.filter((t) => t.key !== key);
    const lines = describeUserTypesChange(current, next);
    const r = await saveUserTypes(services.db, actor, access, next, services.siteName);
    if (!r.ok) return done({ ok: false, message: r.message }, 400);
    return done({
      ok: true,
      changeId: r.changeId,
      message: r.changeId ? `Saved: ${lines.join("; ")}.` : "Nothing had changed, so nothing was saved.",
    });
  }

  // The form's settings. Each part is read only when the form had it, so a form that sends one part leaves the
  // others as they are.
  const settings = await loadSettings(services.db, services.siteName);
  const canDemo = me.permissions.includes("settings.manage") && !me.demo;
  const listed = new Set(form.getAll("types").map(String));
  const nextTypes = current.map((t) =>
    listed.has(t.key)
      ? {
          ...t,
          // A permission the page doesn't show (the Integrations package's, while it is off) keeps its value.
          permissions: permissions.filter((p) =>
            shown.includes(p)
              ? form.getAll(`p:${t.key}`).map(String).filter(isPermission).includes(p)
              : t.permissions.includes(p),
          ),
        }
      : t,
  );
  const typeLines = describeUserTypesChange(current, nextTypes);
  const demoSent = form.has("demoShown");
  if (demoSent && !canDemo)
    return done({ ok: false, message: "Only people who can change settings can do this." }, 403);
  const demoOn = demoSent ? form.get("demo") === "on" : settings.demo.on;
  const emailSent = form.has("welcomeSubject");
  const email = emailSent
    ? { subject: String(form.get("welcomeSubject") ?? ""), body: String(form.get("welcomeBody") ?? "") }
    : settings.welcomeEmail;
  const emailChanged =
    email.subject !== settings.welcomeEmail.subject || email.body !== settings.welcomeEmail.body;
  const values = held(nextTypes, shown, canDemo ? demoOn : null, email);
  const refused = (errors: Record<string, string>) =>
    data<Result>({ stage: "errors", values, errors }, { status: 400 });

  // The email is checked first, so nothing is saved while any part would be refused.
  if (emailChanged) {
    const p = await previewChange(services.db, "welcomeEmail", email, services.siteName);
    if (!p.ok)
      return refused(
        Object.fromEntries(
          Object.entries(p.errors).map(([k, m]) => [
            k === "body" ? "welcomeBody" : k === "subject" ? "welcomeSubject" : k,
            m,
          ]),
        ),
      );
  }

  if (intent === "apply" || intent === "matrix") {
    const ids: string[] = [];
    const said: string[] = [];
    // A part refused after another was saved puts that one back, so a refused save changes nothing.
    const refusedAfter = async (errors: Record<string, string>) => {
      for (const id of [...ids].reverse())
        await undoAnyChange(services.db, actor, access, id, services.siteName);
      return refused(errors);
    };
    if (typeLines.length) {
      const r = await saveUserTypes(services.db, actor, access, nextTypes, services.siteName);
      if (!r.ok) return refused({ types: r.message });
      if (r.changeId) {
        ids.push(r.changeId);
        said.push(`Saved: ${typeLines.join("; ")}.`);
      }
    }
    if (demoOn !== settings.demo.on) {
      const r = await applyChange(
        services.db,
        actor,
        "demo",
        { on: demoOn },
        { siteName: services.siteName },
      );
      if (!r.ok) return refusedAfter({ demo: Object.values(r.errors)[0] ?? "Not saved." });
      if (r.changeId) {
        ids.push(r.changeId);
        said.push(
          demoOn
            ? "This is now a demonstration site. You can give people the Demo administrator type."
            : "This is no longer a demonstration site.",
        );
      }
    }
    if (emailChanged) {
      const r = await applyChange(services.db, actor, "welcomeEmail", email, { siteName: services.siteName });
      if (!r.ok) return refusedAfter({ welcomeBody: Object.values(r.errors)[0] ?? "Not saved." });
      if (r.changeId) {
        ids.push(r.changeId);
        said.push("The welcome email is saved; the next ones sent will use it.");
      }
    }
    return data<Result>({
      stage: "saved",
      changeIds: ids,
      message: ids.length ? said.join(" ") : "Nothing had changed, so nothing was saved.",
    });
  }

  // Sent before the page's scripts loaded: the page shows what will change, to check before saving.
  const before = held(current, shown, canDemo ? settings.demo.on : null, settings.welcomeEmail);
  return data<Result>({
    stage: "preview",
    values,
    lines: describeChanges(fieldsFor(current, shown, canDemo), before, values),
  });
}

/** Fills an email's placeholders with the sample details, as the email sent fills them with a person's. */
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{([^{}]*)\}/g, (whole, key: string) => values[key] ?? whole);

export default function PeopleSettings({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>() as Result | undefined;
  const inPopup = useRefusalInPopup();
  const busy = useNavigation().state !== "idle";
  const { types, custom, shown, demo, sample } = loaderData;
  const fields = useMemo(() => fieldsFor(custom, shown, demo !== null), [custom, shown, demo]);
  const saved = useMemo(
    () => held(custom, shown, demo ? demo.on : null, loaderData.welcome),
    [custom, shown, demo, loaderData.welcome],
  );
  const draft = useSettingsDraft({
    fields,
    saved,
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });

  // How many people the changes to user types would reach.
  const affected = custom
    .filter((t) => shown.some((p) => draft.changed(permKey(t.key, p))))
    .reduce((n, t) => n + (types.find((x) => x.key === t.key)?.people ?? 0), 0);
  const typesChanged = custom.some((t) => shown.some((p) => draft.changed(permKey(t.key, p))));

  const createRefused = result?.stage === "done" && !result.ok && result.intent === "create";
  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeIds.length ? (
            <>
              {result.message} It is in the <Link to="/admin/history">change history</Link>.
            </>
          ) : (
            result.message
          ),
        }
      : result?.stage === "done" && !(createRefused && inPopup)
        ? { ok: result.ok, message: result.message }
        : null;
  const undo =
    result?.stage === "saved" && result.changeIds.length
      ? { changeId: result.changeIds.join(",") }
      : result?.stage === "done" && result.ok && result.changeId
        ? { changeId: result.changeId }
        : null;

  return (
    <div className="k-page st-page st-page-wide">
      <PhoneHead title="People" sub="People settings">
        <PeopleActions />
      </PhoneHead>
      <div className="k-tools">
        <NewUserType
          refusal={createRefused ? (result as { message: string }).message : null}
          formKey={result?.stage === "done" ? (result.changeId ?? "new") : "new"}
          busy={busy}
        />
        <span className="flex-1" />
        <ViewTabs
          title="People"
          tabs={[
            { to: "/admin/people", label: "People" },
            { to: "/admin/people/settings", label: "People settings" },
          ]}
        />
      </div>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/people/settings">
          <SentAgain values={result.values} custom={custom} shown={shown} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={undo}
        after={<OwnTypes custom={custom} busy={busy} />}
      >
        <SettingGroup title="User types">
          <SettingNote>
            <p>
              What each user type can do. Built-in user types can't be changed. Tick permissions for your own
              user types; you can only give permissions you have yourself.
            </p>
            {typesChanged && (
              <p role="status">
                These changes reach {affected} {affected === 1 ? "person" : "people"}.
              </p>
            )}
          </SettingNote>
          {custom.map((t) => (
            <input key={t.key} type="hidden" name="types" value={t.key} />
          ))}
          <Matrix types={types} shown={shown} draft={draft} />
        </SettingGroup>
        {demo && (
          <SettingGroup title="Demonstration site">
            <SettingRow
              field="demo"
              help="For a site that people try out. Leave it off for a site used for real training."
            >
              <SettingSwitch />
              <input type="hidden" name="demoShown" value="1" />
            </SettingRow>
            <SettingNote>
              <details className="st-more">
                <summary>What a demonstration site does</summary>
                <p>
                  You can give people the Demo administrator type. They see every page and can try courses,
                  groups and learners, but can't change settings, send emails, delete people, connect Claude
                  or download people's details. The site sends no automatic emails. On a site hosted on
                  Cloudflare, every night at 3am UK time its courses, groups and learners are replaced with
                  the example set; staff accounts and settings stay as they are. A site on its own server is
                  not reset by itself.
                </p>
              </details>
            </SettingNote>
          </SettingGroup>
        )}
        <SettingGroup title="Welcome email">
          <SettingNote>
            <p>
              Sent to new people when you choose to, from the People list or when adding someone. Placeholders
              filled in for each person: {"{name}, {firstName}, {site}, {signInLink}"}.
            </p>
          </SettingNote>
          <SettingRow field="welcomeSubject">
            <SettingText />
          </SettingRow>
          <SettingRow field="welcomeBody" wide>
            <SettingTextArea rows={9} />
          </SettingRow>
          <SettingRow label="With sample details, it reads" wide>
            <div className="rounded-xl bg-(--fill) p-3">
              <p className="font-semibold">{fill(draft.values.welcomeSubject ?? "", sample)}</p>
              <p className="whitespace-pre-line">{fill(draft.values.welcomeBody ?? "", sample)}</p>
            </div>
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}

type TypeRow = Route.ComponentProps["loaderData"]["types"][number];

/**
 * Permissions against user types, as a grid of tick boxes: each stays under its type, and the grid scrolls sideways on a
 * narrow screen rather than folding into a list. A changed permission carries the row's dot, with its words.
 */
function Matrix({
  types,
  shown,
  draft,
}: {
  types: TypeRow[];
  shown: readonly Permission[];
  draft: SettingsDraft;
}) {
  return (
    // On a narrow screen the grid scrolls sideways: the area takes focus, so it can be scrolled from the keyboard.
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard (WCAG 2.1.1).
    <section className="relative overflow-x-auto" tabIndex={0} aria-label="Permissions by user type">
      <table className="w-full min-w-[720px] border-collapse text-[0.8125rem]">
        <caption className="sr-only">What each user type can do</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="w-56 py-3 pr-3 pl-3 text-left align-bottom text-xs font-semibold text-(--tx2)"
            >
              Permission
            </th>
            {types.map((t) => (
              <th key={t.key} scope="col" className="p-3 text-center align-bottom font-semibold">
                <span className="block">{t.label}</span>
                <span className="k-tag mt-1 font-normal">
                  {t.people} {t.people === 1 ? "person" : "people"}
                </span>
                {t.builtIn ? (
                  <span className="block text-xs font-normal text-(--tx2)">Built in</span>
                ) : (
                  <a href={`#edit-${t.key}`} className="k-lnk block text-xs">
                    Edit<span className="sr-only"> {t.label}</span>
                  </a>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p} className="border-t border-(--hair2)">
              <th scope="row" className="py-2 pr-3 pl-3 text-left font-normal">
                {permissionLabels[p]}
              </th>
              {types.map((t) => {
                if (t.builtIn) {
                  const on = t.permissions.includes(p);
                  return (
                    <td key={t.key} className="p-2 text-center">
                      <span
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                          on ? "bg-(--accs) text-(--acct)" : "text-(--tx2)"
                        }`}
                      >
                        {on ? <KIcon name="tick" size={16} /> : <span aria-hidden="true">–</span>}
                        <span className="sr-only">
                          {t.label}: {permissionLabels[p]}, {on ? "allowed" : "not allowed"} (built in)
                        </span>
                      </span>
                    </td>
                  );
                }
                const k = permKey(t.key, p);
                const on = draft.values[k] === "on";
                const changed = draft.changed(k);
                const dot = `${k.replace(/[^a-z0-9-]/gi, "-")}-changed`;
                return (
                  <td key={t.key} className="p-2 text-center" data-changed={changed ? "" : undefined}>
                    <label className="inline-flex h-11 w-11 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        name={`p:${t.key}`}
                        value={p}
                        checked={on}
                        aria-describedby={changed ? dot : undefined}
                        onChange={(e) => draft.set(k, e.target.checked ? "on" : "")}
                        className="k-check"
                      />
                      <span className="sr-only">
                        {t.label}: {permissionLabels[p]}
                      </span>
                    </label>
                    {changed && (
                      <span id={dot} className="st-dot -ml-2">
                        <span className="sr-only">Changed, not saved</span>
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Add a user type: a small form in a popup, from the page's tools. It starts with no permissions. */
function NewUserType({ refusal, formKey, busy }: { refusal: string | null; formKey: string; busy: boolean }) {
  return (
    <Popup
      label={
        <>
          <KIcon name="plus" size={16} />
          New user type
        </>
      }
      openerClassName="k-btn k-btn-alt k-btn-sm whitespace-nowrap"
      title="Add a user type"
      refusal={refusal}
    >
      {/* A new form after each user type is added, so the next starts empty. */}
      <Form key={formKey} method="post" className="space-y-3">
        <input type="hidden" name="intent" value="create" />
        <div className="space-y-1">
          <label htmlFor="new-label" className="k-label">
            Name
          </label>
          <input id="new-label" name="label" className={input} maxLength={40} />
        </div>
        <div className="space-y-1">
          <label htmlFor="new-description" className="k-label">
            Description
          </label>
          <input id="new-description" name="description" className={input} maxLength={200} />
          <p className="k-hint">It starts with no permissions; tick them in User types.</p>
        </div>
        <PopupActions>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Create user type
          </button>
        </PopupActions>
      </Form>
    </Popup>
  );
}

/** The organisation's own user types, as a list: rename one, or delete one nobody has, with Undo after. */
function OwnTypes({ custom, busy }: { custom: CustomType[]; busy: boolean }) {
  if (custom.length === 0) return null;
  return (
    <SettingGroup title="Your own user types">
      <ul>
        {custom.map((t) => (
          <li key={t.key} id={`edit-${t.key}`} className="st-row">
            <Form
              method="post"
              className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_2fr_auto] sm:items-end"
            >
              <input type="hidden" name="intent" value="edit" />
              <input type="hidden" name="key" value={t.key} />
              <div className="space-y-1">
                <label htmlFor={`label-${t.key}`} className="k-label">
                  Name
                </label>
                <input
                  id={`label-${t.key}`}
                  name="label"
                  defaultValue={t.label}
                  key={t.label}
                  className={input}
                  maxLength={40}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`description-${t.key}`} className="k-label">
                  Description
                </label>
                <input
                  id={`description-${t.key}`}
                  name="description"
                  defaultValue={t.description}
                  key={t.description}
                  className={input}
                  maxLength={200}
                />
              </div>
              <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                Save<span className="sr-only"> {t.label}</span>
              </button>
            </Form>
            {/* Deleted straight away: the page then says so with Undo, which puts it back (decision 61). */}
            <Form method="post">
              <input type="hidden" name="intent" value="delete" />
              <input type="hidden" name="key" value={t.key} />
              <button type="submit" className="k-btn k-btn-alt st-risky" disabled={busy}>
                Delete {t.label}
              </button>
            </Form>
          </li>
        ))}
      </ul>
    </SettingGroup>
  );
}

/** The same values again, for the Save of a form that was sent before scripts loaded. */
function SentAgain({
  values,
  custom,
  shown,
}: {
  values: Held;
  custom: CustomType[];
  shown: readonly Permission[];
}) {
  return (
    <>
      {custom.map((t) => (
        <span key={t.key}>
          <input type="hidden" name="types" value={t.key} />
          {shown
            .filter((p) => values[permKey(t.key, p)] === "on")
            .map((p) => (
              <input key={p} type="hidden" name={`p:${t.key}`} value={p} />
            ))}
        </span>
      ))}
      {"demo" in values && (
        <>
          <input type="hidden" name="demoShown" value="1" />
          <input type="hidden" name="demo" value={values.demo} />
        </>
      )}
      <input type="hidden" name="welcomeSubject" value={values.welcomeSubject} />
      <input type="hidden" name="welcomeBody" value={values.welcomeBody} />
    </>
  );
}
