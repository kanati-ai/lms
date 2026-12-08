import { useMemo } from "react";
import { data, Link, useNavigation } from "react-router";
import { EmailSample, MessageField } from "~/components/email-message";
import { secondaryButton } from "~/components/forms";
import { IconSquare } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  onOff,
  type SettingChange,
  type SettingFields,
  SettingGroup,
  SettingRow,
  SettingSwitch,
  SettingsForm,
  SettingText,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { type AddonEmailRef, findAddonEmail, wordingProblem } from "~/server/addons/emails.server";
import { requireAddons } from "~/server/addons/guard.server";
import { requireStaff } from "~/server/admin.server";
import { emailBody, fillPlaceholders } from "~/server/email/templates";
import type { AppServices } from "~/server/services";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/addon-email";

/**
 * One of the emails an add-on lists in Notifications (docs/features/add-ons.md, the `email` place): whether it is
 * sent, and its wording, which starts as the add-on's own. Both are kept in the add-ons section of the settings, so
 * each change is in the change history and can be undone. The page is a settings form of the next-gen look
 * (docs/features/next-gen-look.md, "A settings form"): changes are listed before they are saved, and the sample
 * email follows the wording as it is typed.
 */

export const handle: FrameHandle<{ label: string } | undefined> = {
  title: "Notifications and email log",
  frame: {
    title: "label",
    trail: (l) => (l ? { name: l.label } : undefined),
    panel: () => changesPanel(),
    panelStarts: "folded",
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.label ?? "Email"} | Notifications | Administration` }];
}

async function open(services: AppServices, request: Request, params: Route.LoaderArgs["params"]) {
  const access = await requireStaff(services, request, menuPermission("/admin/notifications"));
  const settings = await loadSettings(services.db, services.siteName);
  const email = findAddonEmail(settings, `${params.author}/${params.name}`, params.key);
  if (!email) throw data("That email is not on this site.", { status: 404 });
  return { ...access, settings, email };
}

/** What Sam Sample's details are: the common ones, and each of the add-on's own shown by what it is. */
function sampleValues(email: AddonEmailRef, site: string, baseURL: string): Record<string, string> {
  const values: Record<string, string> = {
    name: "Sam Sample",
    firstName: "Sam",
    site,
    signInLink: `${baseURL.replace(/\/$/, "")}/`,
  };
  for (const p of email.placeholders) if (!(p.key in values)) values[p.key] = `(${p.help || p.key})`;
  return values;
}

const FIELDS: SettingFields = {
  on: { label: "Send this email", words: onOff },
  subject: { label: "Subject", words: (v) => (v.trim() ? `"${v.trim()}"` : "Nothing") },
  body: {
    label: "Message",
    words: (v) => {
      const one = v.replace(/\s+/g, " ").trim();
      return one ? `"${one.length > 60 ? `${one.slice(0, 60).trimEnd()}...` : one}"` : "Nothing";
    },
  },
};

type Held = Record<string, string>;
const held = (on: boolean, wording: { subject: string; body: string }): Held => ({
  on: on ? "on" : "",
  subject: wording.subject,
  body: wording.body,
});

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  const { settings, email } = await open(services, request, params);
  return {
    id: email.addon.description.id,
    key: email.key,
    label: email.label,
    name: email.addon.description.name,
    about: email.about,
    when: email.when,
    on: email.on,
    problem: email.problem,
    wording: email.wording,
    standard: email.standard,
    placeholders: email.placeholders,
    // The sample email is drawn in the page from these, so it follows the wording as it is typed.
    sampleValues: sampleValues(email, settings.site.name, services.baseURL),
  };
}

type Result =
  | { stage: "preview"; values: Held; lines: SettingChange[] }
  | { stage: "errors"; values: Held; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  const { actor, access, settings, email } = await open(services, request, params);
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
    return data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  if (!["apply", "save", "preview", "original"].includes(intent))
    return data<Result>(
      { stage: "done", ok: false, message: "That action is not recognised." },
      { status: 400 },
    );
  // A switch is sent as "on"; "1" is what the page sent before it was a settings form.
  const on = form.get("on") === "on" || form.get("on") === "1";
  const wording =
    intent === "original"
      ? email.standard
      : {
          subject: String(form.get("subject") ?? "")
            .replace(/[\r\n]+/g, " ")
            .trim(),
          body: String(form.get("body") ?? "")
            .replace(/\r\n/g, "\n")
            .trim(),
        };
  const values = held(on, wording);
  const allowed = email.placeholders.map((p) => p.key);
  const problem = wordingProblem(wording, allowed);
  if (problem) {
    // The field at fault: the subject when it fails on its own, otherwise the message.
    const field = wordingProblem({ subject: wording.subject, body: "-" }, allowed) ? "subject" : "body";
    return data<Result>({ stage: "errors", values, errors: { [field]: problem } }, { status: 400 });
  }
  // Sent before scripts load: the page shows what will change, to check before saving.
  if (intent === "preview" || intent === "original")
    return data<Result>({
      stage: "preview",
      values,
      lines: describeChanges(FIELDS, held(email.on, email.wording), values),
    });
  const id = email.addon.description.id;
  const own = { ...(settings.addons.emails[id] ?? {}) };
  own[email.key] = {
    ...(on ? {} : { on: false }),
    ...(wording.subject !== email.standard.subject ? { subject: wording.subject } : {}),
    ...(wording.body !== email.standard.body ? { body: wording.body } : {}),
  };
  const r = await applyChange(
    services.db,
    actor,
    "addons",
    { ...settings.addons, emails: { ...settings.addons.emails, [id]: own } },
    { siteName: services.siteName },
  );
  if (!r.ok)
    return data<Result>(
      { stage: "errors", values, errors: { _: Object.values(r.errors)[0] ?? "Not saved." } },
      { status: 400 },
    );
  return data<Result>({
    stage: "saved",
    changeId: r.changeId,
    message: r.changeId ? `Saved ${email.label}.` : "Nothing had changed, so nothing was saved.",
  });
}

export default function AddonEmailPage({ loaderData: d, actionData }: Route.ComponentProps) {
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const saved = useMemo(() => held(d.on, d.wording), [d.on, d.wording]);
  const draft = useSettingsDraft({
    fields: FIELDS,
    saved,
    // Drawn again after the form was sent before scripts loaded: the form holds what was sent.
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  const v = draft.values;
  const sample = {
    subject: fillPlaceholders(v.subject ?? "", d.sampleValues).replace(/[\r\n]+/g, " "),
    html: emailBody(v.body ?? "", d.sampleValues).html,
  };
  const isStandard = v.subject === d.standard.subject && v.body === d.standard.body;
  const wordingChanged = draft.changed("subject") || draft.changed("body");
  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeId ? (
            <>
              {result.message} It is in the <Link to="/admin/history">change history</Link>.
            </>
          ) : (
            result.message
          ),
        }
      : result?.stage === "done"
        ? { ok: result.ok, message: result.message }
        : null;

  return (
    <div className="k-page st-page" data-addon-email={`${d.id}:${d.key}`}>
      <section aria-labelledby="email-h" className="k-card k-sum mb-3">
        <IconSquare icon="mail" colour="#3A6FD8" />
        <div className="k-sum-t">
          <h1 id="email-h">{d.label}</h1>
          <p className="k-cs mt-1">
            {d.about ? `${d.about.replace(/\.$/, "")}. ` : ""}
            {d.when ? `${d.when.replace(/\.$/, "")}. ` : ""}From {d.name}, an add-on on this site.
          </p>
        </div>
      </section>
      {d.problem && (
        <p role="alert" className="k-note k-note-bad mb-3" data-addon-problem="">
          {d.problem} It is not sent until {d.name} is put right.
        </p>
      )}
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo={`/admin/notifications/add-ons/${d.id}/${d.key}`}>
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
        after={
          <>
            <EmailSample
              subject={sample.subject}
              html={sample.html}
              note={
                wordingChanged ? "With the changes not saved, and sample details." : "With sample details."
              }
            />
            <p className="mb-3">
              <Link to="/admin/notifications" className="k-lnk">
                Back to Notifications
              </Link>
            </p>
          </>
        }
      >
        <SettingGroup title="Whether it is sent">
          <SettingRow
            field="on"
            help={`${d.name} sends it from its own code. While it is off, ${d.name} is told it is switched off and nothing is sent.`}
          >
            <SettingSwitch />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Wording">
          <SettingRow field="subject" wide>
            <SettingText />
          </SettingRow>
          <SettingRow field="body" wide>
            <MessageField placeholders={d.placeholders} />
          </SettingRow>
          <SettingRow
            label="The add-on's own wording"
            help={
              isStandard
                ? "This is the wording the add-on came with."
                : "Put back, it is listed as a change to check before saving."
            }
          >
            <button
              type="submit"
              name="intent"
              value="original"
              className={`${secondaryButton} k-btn-sm`}
              disabled={busy || isStandard}
              onClick={(e) => {
                // With scripts, the add-on's wording is put in the form and listed as a change. Before they load the
                // button sends the form, and the next page shows the change to check.
                e.preventDefault();
                draft.set("subject", d.standard.subject);
                draft.set("body", d.standard.body);
              }}
            >
              Put back the add-on's wording
            </button>
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}
