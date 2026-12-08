import { useMemo } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { EmailSample, MessageField } from "~/components/email-message";
import { StatusPill, when } from "~/components/email-ui";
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
  SettingNote,
  SettingRow,
  SettingSelect,
  SettingSwitch,
  SettingsForm,
  SettingText,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import {
  alwaysSent,
  clock,
  defaultNotifications,
  type EmailKey,
  emailInfo,
  isEmailKey,
  type Notifications,
  notificationsSchema,
  placeholderHelp,
  purchaseEmailKeys,
} from "~/config/notifications";
import { applyChange, loadSettings, previewChange } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { useTerms } from "~/lib/terms";
import { requireStaff } from "~/server/admin.server";
import { emailBody, fillPlaceholders } from "~/server/email/templates";
import { recentBatches } from "~/server/email-log.server";
import { processEmailQueue } from "~/server/email-queue.server";
import { logError } from "~/server/log";
import { sampleValues, sendTests, whenText } from "~/server/notifications.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/notification";

// One email's page, as a settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form";
// docs/features/notifications-and-email-log.md): when it is sent and its wording are rows, the sample email
// follows the wording as it is typed, and every change is listed before it is saved through the configuration
// model, with the change history and undo. The bar names the place; the page's own heading is the email's name, in
// its summary card.
export const handle: FrameHandle<{ label: string } | undefined> = {
  title: "Notifications and email log",
  guides: ["ADM-MSG-HT-01"],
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

type Values = Record<string, unknown> & { subject: string; body: string };

function keyFrom(param: string | undefined, integrations?: boolean): EmailKey {
  if (!param || !isEmailKey(param)) throw data("That email could not be found.", { status: 404 });
  // A purchase's own emails exist only while the Integrations package is on (decision 42).
  if (purchaseEmailKeys.includes(param) && !integrations)
    throw data("That email could not be found.", { status: 404 });
  return param;
}

/** The settings of when an email is sent that each email has, with the choices for each. */
type Timing = {
  field: "days" | "every" | "times" | "hour";
  label: string;
  help?: string;
  choices: number[];
  words: (n: number) => string;
};
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const inDays = (n: number) => plural(n, "day");
const inTimes = (n: number) => plural(n, "time");
const CHOICES = {
  days: [1, 2, 3, 5, 7, 10, 14, 21, 30],
  expiring: [7, 14, 21, 30, 45, 60, 90],
  stalled: [3, 5, 7, 10, 14, 21, 30, 45, 60, 90],
  every: [1, 2, 3, 5, 7, 14, 21, 30],
  times: [1, 2, 3, 4, 5, 6, 8, 10],
  hours: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
};
const repeat: Timing = { field: "every", label: "Repeat every", choices: CHOICES.every, words: inDays };
const TIMING: Partial<Record<EmailKey, Timing[]>> = {
  dueSoon: [
    {
      field: "days",
      label: "Days before the due date",
      help: "Sent once for each due date.",
      choices: CHOICES.days,
      words: inDays,
    },
  ],
  certificateExpiring: [
    { field: "days", label: "Days before a certificate expires", choices: CHOICES.expiring, words: inDays },
  ],
  stalled: [
    {
      field: "days",
      label: "Days without progress",
      help: "Not after the due date: the overdue email takes over.",
      choices: CHOICES.stalled,
      words: inDays,
    },
    repeat,
    { field: "times", label: "Times at most", help: "In all.", choices: CHOICES.times, words: inTimes },
  ],
  overdue: [
    { ...repeat, help: "The first is sent once the due date has passed." },
    {
      field: "times",
      label: "Times at most",
      help: "While it is still overdue.",
      choices: CHOICES.times,
      words: inTimes,
    },
  ],
  groupSummary: [
    {
      field: "hour",
      label: "Hour on Mondays (UK time)",
      help: "Sent only when there is something to report.",
      choices: CHOICES.hours,
      words: clock,
    },
  ],
};
TIMING.adminSummary = TIMING.groupSummary;

/** Whether the email has its own switches: the sign-in link and a purchase's own emails are always sent. */
const switchable = (key: EmailKey) => key !== "signIn" && !alwaysSent(key);

/** A message in a few words, for the list of changes: its start, in quotation marks. */
function aMessage(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  if (!one) return "Nothing";
  return `"${one.length > 60 ? `${one.slice(0, 60).trimEnd()}...` : one}"`;
}

/** What each setting of this email is called on its row and in the list of changes, and how its value reads. */
function fieldsFor(key: EmailKey, t: (text: string) => string = (s) => s): SettingFields {
  const fields: SettingFields = {};
  for (const x of TIMING[key] ?? [])
    fields[x.field] = { label: x.label, words: (v) => (v === "" ? "Nothing" : x.words(Number(v))) };
  if (key === "overdue")
    fields.copyLead = { label: t("Copy the person's group leads into the last reminder"), words: onOff };
  if (switchable(key)) {
    fields.on = { label: "Send this email", words: onOff };
    fields.optOut = { label: "People can turn it off", words: (v) => (v === "on" ? "Yes" : "No") };
  }
  fields.subject = { label: "Subject", words: (v) => (v.trim() ? `"${v.trim()}"` : "Nothing") };
  fields.body = { label: "Message", words: aMessage };
  return fields;
}

/** The email's settings as the page holds them: every value as words. */
function held(key: EmailKey, v: Values): Record<string, string> {
  const out: Record<string, string> = {};
  for (const x of TIMING[key] ?? []) out[x.field] = String(v[x.field] ?? "");
  if (key === "overdue") out.copyLead = v.copyLead ? "on" : "";
  if (switchable(key)) {
    out.on = v.on ? "on" : "";
    out.optOut = v.optOut ? "on" : "";
  }
  out.subject = v.subject;
  out.body = v.body;
  return out;
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/notifications"));
  const key = keyFrom(params.key, services.integrations);
  const settings = await loadSettings(services.db, services.siteName);
  const values = settings.notifications[key] as Values;
  const standard = defaultNotifications()[key];
  return {
    key,
    label: emailInfo[key].label,
    about: emailInfo[key].about,
    when: whenText(key, settings.notifications),
    values,
    original: { subject: standard.subject, body: standard.body },
    placeholders: emailInfo[key].placeholders.map((p) => ({ key: p, help: placeholderHelp[p] ?? "" })),
    // The sample email is drawn in the page from these, so it follows the wording as it is typed.
    sampleValues: sampleValues(key, settings.site.name, services.baseURL),
    colours: { background: settings.branding.primaryColour, text: settings.branding.primaryTextColour },
    batches: await recentBatches(services.db, key),
    now: new Date().toISOString(),
  };
}

function valuesFrom(key: EmailKey, form: FormData, current: Values): Values {
  const n = (k: string) => Number(form.get(k));
  // A switch is sent as "on"; "1" is what the page sent before it was a settings form.
  const yes = (k: string) => form.get(k) === "on" || form.get(k) === "1";
  const out: Values = {
    ...current,
    subject: String(form.get("subject") ?? ""),
    body: String(form.get("body") ?? "").replace(/\r\n/g, "\n"),
  };
  if (key !== "signIn") {
    // A purchase's own emails are always sent (decision 42).
    out.on = alwaysSent(key) || yes("on");
    out.optOut = !alwaysSent(key) && yes("optOut");
  }
  for (const x of TIMING[key] ?? []) out[x.field] = n(x.field);
  if (key === "overdue") out.copyLead = yes("copyLead");
  return out;
}

type Held = Record<string, string>;
type Result =
  | { stage: "preview"; values: Held; lines: SettingChange[] }
  | { stage: "errors"; values: Held; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/notifications"));
  const key = keyFrom(params.key, services.integrations);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const settings = await loadSettings(services.db, services.siteName);
  const current = settings.notifications;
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
  if (key === "signIn" && intent === "test")
    return data<Result>({ stage: "done", ok: false, message: "Ask for a sign-in link to see this email." });
  if (intent === "test") {
    const r = await sendTests(services.db, { id: actor.id as string, kind: actor.kind }, [key], {
      name: settings.site.name,
      baseURL: services.baseURL,
    });
    await processEmailQueue(services, 10).catch((e) => logError("email.queue", e));
    return data<Result>({ stage: "done", ok: r.ok, message: r.message });
  }
  let values = valuesFrom(key, form, current[key] as Values);
  // Sent before scripts load, "Put back the original wording" shows that wording as a change to check.
  if (intent === "original") {
    const d = defaultNotifications()[key];
    values = { ...values, subject: d.subject, body: d.body };
  }
  const parsed = notificationsSchema.shape[key].safeParse(values);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0] ?? "_")] ??= i.message;
    return data<Result>({ stage: "errors", values: held(key, values), errors }, { status: 400 });
  }
  const next = { ...current, [key]: parsed.data } as Notifications;
  if (intent === "apply") {
    const r = await applyChange(services.db, actor, "notifications", next, { siteName: services.siteName });
    if (!r.ok)
      return data<Result>(
        {
          stage: "errors",
          values: held(key, values),
          errors: { _: Object.values(r.errors)[0] ?? "Not saved." },
        },
        { status: 400 },
      );
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId ? `${emailInfo[key].label} saved.` : "Nothing had changed, so nothing was saved.",
    });
  }
  const p = await previewChange(services.db, "notifications", next, services.siteName);
  if (!p.ok)
    return data<Result>(
      {
        stage: "errors",
        values: held(key, values),
        errors: { _: Object.values(p.errors)[0] ?? "Check the email." },
      },
      { status: 400 },
    );
  const after = held(key, parsed.data as Values);
  return data<Result>({
    stage: "preview",
    values: after,
    lines: describeChanges(fieldsFor(key), held(key, current[key] as Values), after),
  });
}

const withCurrent = (list: number[], current: number) =>
  list.includes(current) ? list : [...list, current].sort((a, b) => a - b);

export default function EmailPage({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const { terms, t } = useTerms();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` is made afresh each time; it changes with `terms`
  const fields = useMemo(() => fieldsFor(d.key, t), [d.key, terms]);
  const saved = useMemo(() => held(d.key, d.values as Values), [d.key, d.values]);
  const draft = useSettingsDraft({
    fields,
    saved,
    // Drawn again after the form was sent before scripts loaded: the form holds what was sent.
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  const v = draft.values;
  const sample = {
    subject: fillPlaceholders(v.subject ?? "", d.sampleValues).replace(/[\r\n]+/g, " "),
    html: emailBody(v.body ?? "", d.sampleValues, d.colours).html,
  };
  const wordingChanged = draft.changed("subject") || draft.changed("body");
  const isOriginal = v.subject === d.original.subject && v.body === d.original.body;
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
  const timing = TIMING[d.key] ?? [];

  return (
    <div className="k-page st-page">
      <section aria-labelledby="email-h" className="k-card k-sum mb-3">
        <IconSquare icon="mail" colour="#3A6FD8" />
        <div className="k-sum-t">
          <h1 id="email-h">{d.label}</h1>
          <p className="k-cs mt-1">
            {d.about}. {d.when}.
          </p>
        </div>
      </section>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo={`/admin/notifications/${d.key}`}>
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
              note={`${wordingChanged ? "With the changes not saved, and sample details." : "With sample details."}${
                d.key !== "signIn" ? " A test uses the saved wording." : ""
              }`}
            >
              {d.key !== "signIn" && (
                <SettingRow label="Send me a test" help="It goes to your own address, in the saved wording.">
                  <Form method="post">
                    <input type="hidden" name="intent" value="test" />
                    <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                      Send me a test
                    </button>
                  </Form>
                </SettingRow>
              )}
            </EmailSample>
            {d.key !== "signIn" && <RecentSends data={d} />}
          </>
        }
      >
        {d.key !== "signIn" && (
          <SettingGroup title="When it is sent">
            {timing.length === 0 && (
              <SettingNote>
                <p>{d.when}.</p>
              </SettingNote>
            )}
            {timing.map((x) => (
              <SettingRow key={x.field} field={x.field} help={x.help}>
                <SettingSelect
                  options={withCurrent(x.choices, Number(saved[x.field])).map((n) => ({
                    value: String(n),
                    label: x.words(n),
                  }))}
                />
              </SettingRow>
            ))}
            {d.key === "overdue" && (
              <SettingRow field="copyLead">
                <SettingSwitch />
              </SettingRow>
            )}
            {switchable(d.key) ? (
              <>
                <SettingRow field="on">
                  <SettingSwitch />
                </SettingRow>
                <SettingRow field="optOut" help="In their notification preferences.">
                  <SettingSwitch />
                </SettingRow>
              </>
            ) : (
              // A purchase's own emails (decision 42): the buyer needs them, so they are always sent.
              <SettingNote>
                <p data-always-sent="">Always sent: a buyer needs it, so it can't be switched off.</p>
              </SettingNote>
            )}
          </SettingGroup>
        )}
        <SettingGroup title="Wording">
          <SettingRow field="subject" wide>
            <SettingText />
          </SettingRow>
          <SettingRow field="body" wide>
            <MessageField placeholders={d.placeholders} />
          </SettingRow>
          <SettingRow
            label="The original wording"
            help="The wording the email came with. Put back, it is listed as a change to check before saving."
          >
            <button
              type="submit"
              name="intent"
              value="original"
              className={`${secondaryButton} k-btn-sm`}
              disabled={busy || isOriginal}
              onClick={(e) => {
                // With scripts, the original wording is put in the form and listed as a change. Before they load the
                // button sends the form, and the next page shows the change to check.
                e.preventDefault();
                draft.set("subject", d.original.subject);
                draft.set("body", d.original.body);
              }}
            >
              Put back the original wording
            </button>
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}

function RecentSends({ data: d }: { data: Route.ComponentProps["loaderData"] }) {
  return (
    <section aria-labelledby="recent-h" className="st-grp">
      <div className="st-gh">
        <h2 id="recent-h">Recent sends of this email</h2>
      </div>
      {d.batches.length === 0 ? (
        <SettingNote>
          <p>None yet.</p>
        </SettingNote>
      ) : (
        <ul>
          {d.batches.map((b) => (
            <li key={b.at} className="st-row">
              <span className="st-lb">
                <span className="st-name">{when(b.at, new Date(d.now))}</span>
                <span className="st-help">
                  {b.people} {b.people === 1 ? "person" : "people"} · {b.by}
                </span>
              </span>
              <span className="st-ctl gap-1">
                {b.sent > 0 && <StatusPill status="sent" text={`${b.sent} sent`} />}
                {b.waiting > 0 && <StatusPill status="queued" text={`${b.waiting} waiting`} />}
                {b.failed > 0 && <StatusPill status="failed" text={`${b.failed} failed`} />}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="st-row">
        <Link to={`/admin/notifications?tab=log&kind=${d.key}`} className="k-lnk">
          See them all in the email log
        </Link>
      </div>
    </section>
  );
}
