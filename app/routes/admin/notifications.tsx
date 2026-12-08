import { asc } from "drizzle-orm";
import { useMemo } from "react";
import { data, Form, Link, redirect, useLocation, useNavigation } from "react-router";
import { StatusPill, timeOnly, when } from "~/components/email-ui";
import { secondaryButton } from "~/components/forms";
import { KIcon, PhoneHead } from "~/components/kanati";
import {
  type ListColumn,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  SelectedPanel,
  SelectTable,
  StandingStrip,
  type StripSegment,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { Popup, PopupActions } from "~/components/popup";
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
  SettingSwitch,
  SettingsForm,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { Term } from "~/components/term";
import { demoEntry, useVisitorDemo } from "~/components/visitor-demo";
import { menuPermission } from "~/config/admin-menu";
import { type LogFilters, PAGE_SIZE, PERIODS, STATUSES } from "~/config/email-log";
import { type Settings, settingsSchema } from "~/config/model";
import {
  type Audience,
  alwaysSent,
  emailInfo,
  emailKeys,
  logLabels,
  purchaseEmailKeys,
} from "~/config/notifications";
import { applyChange, loadSettings } from "~/config/store.server";
import { groups } from "~/db/schema";
import type { FrameHandle, FramePanel } from "~/lib/frame";
import {
  oneChosen,
  selectionOf,
  selectionRevalidate,
  withoutSelection,
  withSelection,
} from "~/lib/list-selection";
import { recordAccess } from "~/server/access-log.server";
import { builtAddons } from "~/server/addons/built.server";
import { addonEmails } from "~/server/addons/emails.server";
import { requireStaff } from "~/server/admin.server";
import {
  filtersFrom,
  listLog,
  logEntry,
  logIds,
  logStanding,
  logStats,
  resend,
  retryAllFailed,
} from "~/server/email-log.server";
import { type SendingStatus, sendingStatus } from "~/server/email-pace.server";
import { processEmailQueue, sentToday } from "~/server/email-queue.server";
import { logError } from "~/server/log";
import { sendTests, whenText } from "~/server/notifications.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/notifications";

type Loaded = Awaited<ReturnType<typeof loader>>;

/** The page's main action: on the emails view, a test of every email to yourself. */
function TestAll({ busy = false }: { busy?: boolean }) {
  return (
    <Form method="post" action="/admin/notifications">
      <input type="hidden" name="intent" value="test-all" />
      <button type="submit" className={secondaryButton} disabled={busy}>
        Send me every email as a test
      </button>
    </Form>
  );
}

// The page has two views (docs/features/next-gen-look.md). The emails the site sends are a settings form: each
// email's switch and the daily limit are rows, and every change is listed before it is saved through the
// configuration model, with the change history and undo; its right panel is the Changes panel, folded when the view
// opens. The email log is a list on the list pattern: its right panel shows the email chosen, or what to do with
// several ticked, and is left as the person last left it.
export const handle: FrameHandle<Loaded> = {
  title: "Notifications and email log",
  guides: ["ADM-MSG-HT-01", "ADM-MSG-HT-02"],
  frame: {
    title: "heading",
    actions: (l) => (l?.tab === "emails" ? <TestAll /> : null),
    panel: (l, at) =>
      l?.tab === "emails" ? changesPanel() : l?.tab === "log" ? logPanel(l, at.search) : undefined,
    panelStarts: (l) => (l?.tab === "emails" ? "folded" : undefined),
  },
};

/** Ticking emails changes only the address's `sel`: the log is fetched again only for the one email shown. */
export const shouldRevalidate = selectionRevalidate;

export function meta() {
  return [{ title: "Notifications and email log | Administration" }];
}

/** The site's own emails the page lists: a purchase's own only while the Integrations package is on (decision 42). */
const listedKeys = (integrations: boolean) =>
  emailKeys.filter((k) => integrations || !purchaseEmailKeys.includes(k));

/** The emails add-ons list (docs/features/add-ons.md, the `email` place), when any add-on is built into the site. */
const listedAddonEmails = (settings: Settings) => (builtAddons().length ? addonEmails(settings) : []);

/** The key an email's switch is held under on the page, and sent as. */
const siteKey = (key: string) => `on:${key}`;
const addonKey = (id: string, key: string) => `addon:${id}:${key}`;

type Held = Record<string, string>;

/** Every setting on the page, with its name in the list of changes and its value in words. */
function fieldsFor(
  emails: { key: string; label: string; fixed: boolean }[],
  extra: { id: string; key: string; label: string }[],
): SettingFields {
  const fields: SettingFields = {};
  for (const e of emails) if (!e.fixed) fields[siteKey(e.key)] = { label: e.label, words: onOff };
  for (const e of extra)
    fields[addonKey(e.id, e.key)] = { label: e.label, inChanges: `${e.label} (add-on)`, words: onOff };
  fields.perDay = {
    label: "Most automatic emails sent in a day",
    words: (v) => {
      const n = Number(v.replace(/[,\s]/g, ""));
      return v.trim() === "" ? "Nothing" : Number.isFinite(n) ? n.toLocaleString("en-GB") : v;
    },
  };
  return fields;
}

/** The settings as the page holds them: every value as words. */
function heldFrom(
  emails: { key: string; on: boolean; fixed: boolean }[],
  extra: { id: string; key: string; on: boolean }[],
  perDay: number | string,
): Held {
  const out: Held = {};
  for (const e of emails) if (!e.fixed) out[siteKey(e.key)] = e.on ? "on" : "";
  for (const e of extra) out[addonKey(e.id, e.key)] = e.on ? "on" : "";
  out.perDay = String(perDay);
  return out;
}

/** The emails as the page lists them, from the settings. */
function emailsFrom(settings: Settings, integrations: boolean) {
  const n = settings.notifications;
  return listedKeys(integrations).map((k) => ({
    key: k,
    label: emailInfo[k].label,
    about: emailInfo[k].about,
    audience: emailInfo[k].audience,
    when: k === "enrolled" ? "When someone else, or a group's courses, enrols them" : whenText(k, n),
    on: k === "signIn" || alwaysSent(k) ? true : n[k].on,
    optOut: k === "signIn" ? false : n[k].optOut,
    fixed: alwaysSent(k),
  }));
}

function addonEmailsFrom(settings: Settings) {
  return listedAddonEmails(settings).map((e) => ({
    id: e.addon.description.id,
    key: e.key,
    label: e.label,
    about: e.about,
    when: e.when,
    name: e.addon.description.name,
    on: e.on,
    problem: e.problem,
  }));
}

/** docs/features/notifications-and-email-log.md */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, sessionId } = await requireStaff(services, request, menuPermission("/admin/notifications"));
  await recordAccess(services, actor, "access.list", "Email log", { what: "email-log" });
  const params = new URL(request.url).searchParams;
  const now = new Date();
  const settings = await loadSettings(services.db, services.siteName);
  const stats = await logStats(services.db, now);
  const today = await sentToday(services.db);
  // How many are waiting, any pause with its reason, and when they will have gone (decision 0063).
  const sending = await sendingStatus(
    services.db,
    { perDay: settings.emailLimit.perDay, sentToday: today },
    now,
  );
  if (params.get("tab") === "log") {
    // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
    const filters = { ...filtersFrom(params), q: await searchWords(services.secret, sessionId, request) };
    // An earlier address opened one email with `open`; it is now chosen in the list like any other row.
    const opened = params.get("open");
    if (opened) {
      params.delete("open");
      throw redirect(`/admin/notifications${withSelection(params.toString(), [opened])}`);
    }
    const open = oneChosen(params);
    return {
      tab: "log" as const,
      now: now.toISOString(),
      stats,
      sending,
      filters,
      log: await listLog(services.db, filters, now),
      standing: await logStanding(services.db, filters, now),
      entry: open ? await logEntry(services.db, open) : null,
      groups: await services.db
        .select({ id: groups.id, name: groups.name })
        .from(groups)
        .orderBy(asc(groups.name)),
    };
  }
  return {
    tab: "emails" as const,
    now: now.toISOString(),
    stats,
    site: settings.site,
    limit: { perDay: settings.emailLimit.perDay, sentToday: today },
    sending,
    emails: emailsFrom(settings, Boolean(services.integrations)),
    addonEmails: addonEmailsFrom(settings),
  };
}

type Result =
  | { stage: "preview"; values: Held; lines: SettingChange[] }
  | { stage: "errors"; values: Held; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeIds: string[] }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/notifications"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const send = () => processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
  const done = (r: { ok: boolean; message: string }, status = 200) =>
    data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status });
  if (intent === "undo") {
    // One save can change several sections (the emails, the add-ons' emails, the daily limit): each is undone, the
    // last saved first.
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
  if (intent === "apply" || intent === "preview") {
    const settings = await loadSettings(services.db, services.siteName);
    const integrations = Boolean(services.integrations);
    const emails = emailsFrom(settings, integrations);
    const extra = addonEmailsFrom(settings);
    const sent = (k: string) => form.get(k) === "on";
    const perDayText = String(form.get("perDay") ?? "");
    const values = heldFrom(
      emails.map((e) => ({ ...e, on: e.fixed ? e.on : sent(siteKey(e.key)) })),
      extra.map((e) => ({ ...e, on: sent(addonKey(e.id, e.key)) })),
      perDayText,
    );
    const perDay = Number(perDayText.replace(/[,\s]/g, ""));
    const fields = fieldsFor(emails, extra);
    const before = heldFrom(emails, extra, settings.emailLimit.perDay);
    // The daily limit is checked before anything is saved, so a refused limit saves none of the switches.
    const limit = settingsSchema.emailLimit.safeParse({ perDay });
    if (!limit.success)
      return data<Result>(
        {
          stage: "errors",
          values,
          errors: { perDay: limit.error.issues[0]?.message ?? "Give a number of emails." },
        },
        { status: 400 },
      );
    if (intent === "preview")
      return data<Result>({ stage: "preview", values, lines: describeChanges(fields, before, values) });

    const changeIds: string[] = [];
    const n = { ...settings.notifications } as unknown as Record<string, { on: boolean }>;
    for (const e of emails)
      if (!e.fixed) n[e.key] = { ...(n[e.key] as { on: boolean }), on: sent(siteKey(e.key)) };
    const steps: [Parameters<typeof applyChange>[2], unknown][] = [["notifications", n]];
    if (extra.length > 0) {
      const all = { ...settings.addons.emails };
      for (const e of extra) {
        const own = { ...(all[e.id] ?? {}) };
        const { on: _was, ...rest } = own[e.key] ?? {};
        own[e.key] = sent(addonKey(e.id, e.key)) ? rest : { ...rest, on: false };
        all[e.id] = own;
      }
      steps.push(["addons", { ...settings.addons, emails: all }]);
    }
    steps.push(["emailLimit", { perDay }]);
    for (const [key, input] of steps) {
      const r = await applyChange(services.db, actor, key, input, { siteName: services.siteName });
      if (!r.ok) {
        // What was saved before the refusal stays saved, and is offered for undo with the rest.
        return data<Result>(
          {
            stage: "errors",
            values,
            errors: { [key === "emailLimit" ? "perDay" : "_"]: Object.values(r.errors)[0] ?? "Not saved." },
          },
          { status: 400 },
        );
      }
      if (r.changeId) changeIds.push(r.changeId);
    }
    if (perDay !== settings.emailLimit.perDay) await send();
    return data<Result>({
      stage: "saved",
      changeIds,
      message: changeIds.length ? "Notifications saved." : "Nothing had changed, so nothing was saved.",
    });
  }
  if (intent === "test-all") {
    const current = (await loadSettings(services.db, services.siteName)).notifications;
    const keys = emailKeys.filter(
      (k) => k !== "signIn" && current[k].on && (services.integrations || !purchaseEmailKeys.includes(k)),
    );
    const r = await sendTests(services.db, { id: actor.id as string, kind: actor.kind }, keys, {
      name: (await loadSettings(services.db, services.siteName)).site.name,
      baseURL: services.baseURL,
    });
    await send();
    return done(r);
  }
  if (intent === "resend") {
    // Every email that matches the log's filters, on every page, or the ones ticked.
    const ids =
      form.get("all") === "1"
        ? await logIds(
            services.db,
            filtersFrom(
              new URLSearchParams(
                [...form.entries()]
                  .filter(([k]) => k.startsWith("f_"))
                  .map(([k, v]) => [k.slice(2), String(v)] as [string, string]),
              ),
            ),
          )
        : form.getAll("id").map(String).slice(0, 500);
    const r = await resend(services.db, actor, ids);
    await send();
    return done(r);
  }
  if (intent === "retry-all") {
    const r = await retryAllFailed(services.db, actor);
    await send();
    return done(r);
  }
  return done({ ok: false, message: "That action is not recognised." }, 400);
}

const muted = "text-(--tx2)";
const AUDIENCES: { key: Audience; label: string }[] = [
  { key: "learners", label: "To learners" },
  { key: "leads", label: "To group leads and managers" },
  { key: "staff", label: "To staff" },
  { key: "always", label: "Always sent" },
];

/** The page's two views: the emails the site sends, and the log of those it has sent. */
function ViewsNav({ tab }: { tab: "emails" | "log" }) {
  return (
    <nav aria-label="Notifications views" className="k-seg k-seg-lg">
      {(
        [
          ["emails", "/admin/notifications", "Emails the site sends"],
          ["log", "/admin/notifications?tab=log", "Email log"],
        ] as const
      ).map(([key, to, text]) => (
        <Link key={key} to={to} aria-current={tab === key ? "page" : undefined}>
          {text}
        </Link>
      ))}
    </nav>
  );
}

export default function NotificationsPage({ loaderData, actionData }: Route.ComponentProps) {
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  if (loaderData.tab === "emails") return <EmailsTab data={loaderData} result={result} busy={busy} />;
  // The email log is a list on the list pattern, edge to edge.
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        <PhoneHead title="Notifications and email log" />
        {result?.stage === "done" && (
          <p
            role={result.ok ? "status" : "alert"}
            className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}
          >
            {result.message}
          </p>
        )}
      </div>
      <LogTab data={loaderData} busy={busy} />
    </div>
  );
}

type EmailsData = Extract<Route.ComponentProps["loaderData"], { tab: "emails" }>;
type LogData = Extract<Route.ComponentProps["loaderData"], { tab: "log" }>;

/** The daily limit: a number, which may be typed with commas. */
function PerDayField() {
  const c = useSettingControl();
  return (
    <input
      id={c.id}
      name={c.name}
      inputMode="numeric"
      autoComplete="off"
      value={c.value}
      onChange={(e) => c.set(e.target.value)}
      aria-describedby={c.describedBy}
      aria-invalid={c.invalid ? true : undefined}
      className="k-field st-text w-28!"
    />
  );
}

function EmailsTab({
  data: d,
  result,
  busy,
}: {
  data: EmailsData;
  result: Result | undefined;
  busy: boolean;
}) {
  // On the visitor demo, the wording of the two welcomes is changed on settings pages, which are locked.
  const visitors = useVisitorDemo();
  const fields = useMemo(() => fieldsFor(d.emails, d.addonEmails), [d.emails, d.addonEmails]);
  const saved = useMemo(
    () => heldFrom(d.emails, d.addonEmails, d.limit.perDay),
    [d.emails, d.addonEmails, d.limit.perDay],
  );
  const draft = useSettingsDraft({
    fields,
    saved,
    // Drawn again after the form was sent before scripts loaded: the form holds what was sent.
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeIds.length ? (
            <>
              {result.message} {result.changeIds.length === 1 ? "It is" : "They are"} in the{" "}
              <Link to="/admin/history">change history</Link>.
            </>
          ) : (
            result.message
          ),
        }
      : result?.stage === "done"
        ? { ok: result.ok, message: result.message }
        : null;
  const edit = (to: string, label: string) => (
    <Link to={to} aria-label={`Edit ${label}`} className="k-lnk" {...demoEntry(visitors, to)}>
      Edit
    </Link>
  );
  const help = (about: string, sentWhen: string, optOut?: boolean) =>
    `${about.replace(/\.$/, "")}. ${sentWhen.replace(/\.$/, "")}.${optOut ? " People can turn it off." : ""}`;
  const welcome = (label: string, about: string, to: string) => (
    <SettingRow label={label} help={help(about, "When you choose to send it")}>
      {edit(to, label)}
    </SettingRow>
  );

  return (
    <div className="k-page st-page">
      <PhoneHead title="Notifications and email log">
        <TestAll busy={busy} />
      </PhoneHead>
      <div className="mb-3">
        <ViewsNav tab="emails" />
      </div>
      <p className="st-lead">
        Every email the site sends by itself, by who gets it. Switch one off and it is not sent to anyone.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/notifications">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={
          result?.stage === "saved" && result.changeIds.length
            ? { changeId: result.changeIds.join(",") }
            : null
        }
        after={
          <>
            <SettingGroup title="Sent from">
              <SettingRow
                label={d.site.name}
                help={
                  d.site.supportEmail
                    ? `Replies go to ${d.site.supportEmail}.`
                    : "Replies go to the sending address, which nobody reads. Set a support email in Site and branding."
                }
              >
                <Link to="/admin/settings" className="k-lnk">
                  Site and branding
                </Link>
              </SettingRow>
            </SettingGroup>
            <SettingGroup title="Last 30 days">
              <SettingRow
                label={`${d.stats.sent.toLocaleString("en-GB")} sent, ${d.stats.failed.toLocaleString("en-GB")} failed, ${d.stats.waiting.toLocaleString("en-GB")} waiting`}
              >
                <Link to="/admin/notifications?tab=log" className="k-lnk">
                  Open the email log
                </Link>
              </SettingRow>
            </SettingGroup>
          </>
        }
      >
        {AUDIENCES.map((a) => (
          <SettingGroup key={a.key} title={a.label}>
            {a.key === "learners" &&
              welcome("Welcome", "Invites someone new to sign in", "/admin/people/settings")}
            {a.key === "leads" &&
              welcome("Group lead welcome", "Explains what they can see and do", "/admin/groups/settings")}
            {d.emails
              .filter((e) => e.audience === a.key)
              .map((e) =>
                e.fixed ? (
                  <SettingRow key={e.key} label={e.label} help={help(e.about, e.when)}>
                    <span className="inline-flex items-center gap-3">
                      <span className={muted}>Always on</span>
                      {edit(`/admin/notifications/${e.key}`, e.label)}
                    </span>
                  </SettingRow>
                ) : (
                  <SettingRow key={e.key} field={siteKey(e.key)} help={help(e.about, e.when, e.optOut)}>
                    <span className="inline-flex items-center gap-3">
                      <SettingSwitch />
                      {edit(`/admin/notifications/${e.key}`, e.label)}
                    </span>
                  </SettingRow>
                ),
              )}
          </SettingGroup>
        ))}
        {d.addonEmails.length > 0 && (
          <SettingGroup title="From add-ons">
            {d.addonEmails.map((e) => (
              <SettingRow
                key={`${e.id}:${e.key}`}
                field={addonKey(e.id, e.key)}
                help={`${
                  e.problem ?? (e.about ? `${e.about.replace(/\.$/, "")}. From ${e.name}` : `From ${e.name}`)
                }. ${(e.when || "When the add-on sends it").replace(/\.$/, "")}.`}
              >
                <span className="inline-flex items-center gap-3">
                  <SettingSwitch />
                  {edit(`/admin/notifications/add-ons/${e.id}/${e.key}`, e.label)}
                </span>
              </SettingRow>
            ))}
          </SettingGroup>
        )}
        <SettingGroup title="Daily limit">
          <SettingNote>
            <p>
              {d.limit.sentToday.toLocaleString("en-GB")} of {d.limit.perDay.toLocaleString("en-GB")}{" "}
              automatic emails sent today.
              {d.limit.sentToday >= d.limit.perDay
                ? " Today's limit is reached: the rest wait in the queue and go tomorrow."
                : ""}
            </p>
            <SendingWords s={d.sending} />
          </SettingNote>
          <SettingRow
            field="perDay"
            help="A safeguard against a fault or mistake running up the email provider's bill. Sign-in links are never held back."
          >
            <PerDayField />
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}

/**
 * Where sending stands (decision 0063): how many are waiting, any pause with its reason, and roughly when they will
 * all have gone at the current pace and daily limit. Nothing while nothing waits and nothing is paused.
 */
function SendingWords({ s, limitShown = true }: { s: SendingStatus; limitShown?: boolean }) {
  const pause = s.pauseKind === "limit" && limitShown ? "" : s.pause;
  if (s.waiting === 0 && !pause) return null;
  const words = [
    s.waiting > 0
      ? `${s.waiting.toLocaleString("en-GB")} ${s.waiting === 1 ? "email is" : "emails are"} waiting to go.`
      : "",
    pause,
    s.finish,
  ].filter(Boolean);
  return <p data-sending="">{words.join(" ")}</p>;
}

function query(f: LogFilters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ tab: "log" });
  if (f.q) p.set("q", f.q);
  if (f.status) p.set("status", f.status);
  if (f.kind) p.set("kind", f.kind);
  if (f.group) p.set("group", f.group);
  if (f.days !== 30) p.set("days", String(f.days));
  if (f.page > 1) p.set("page", String(f.page));
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return `/admin/notifications?${p}`;
}

/** The log's filters as a "Select all" form sends them: everything but the page. */
const allFilters = (f: LogFilters) =>
  Object.fromEntries(
    Object.entries({ q: f.q, status: f.status, kind: f.kind, group: f.group, days: String(f.days) }).filter(
      ([, v]) => v,
    ),
  );

/** Where the emails stand, in the words the strip, the rows and the panel all use. */
const STANDING: { key: keyof typeof STATUSES; tone: StripSegment["tone"] }[] = [
  { key: "sent", tone: "strong" },
  { key: "queued", tone: "mid" },
  { key: "failed", tone: "bad" },
  { key: "skipped", tone: "faint" },
];

type Row = LogData["log"]["rows"][number];

/** The panel is there only while an email is chosen or ticked: with none chosen the log has the whole width. */
function logPanel(d: LogData, search: URLSearchParams): FramePanel | undefined {
  const sel = selectionOf(
    search,
    d.log.rows.map((r) => r.id),
    d.log.total,
  );
  const email = !sel.all && sel.ids.length <= 1 ? d.entry : null;
  const count = email ? 1 : sel.count;
  if (!count) return undefined;
  return {
    label: count > 1 ? "Emails selected" : "Email",
    count: count || undefined,
    content: <LogPanel d={d} />,
    // On a phone an email comes up as a sheet; closing it lets go of it. Ticked emails wait for "Actions".
    sheet: {
      state: email ? "open" : count ? "ready" : "none",
      closeTo: `/admin/notifications${email ? withoutSelection(search.toString()) : `?${search}`}`,
    },
  };
}

/** The right panel: the email chosen in the log, or Send again for every email ticked. */
function LogPanel({ d }: { d: LogData }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const pageIds = d.log.rows.map((r) => r.id);
  const sel = selectionOf(location.search, pageIds, d.log.total);
  // Sent to the log as it is filtered, with nothing chosen: what happened is said above the list.
  const back = `/admin/notifications${withoutSelection(location.search)}`;
  const e = !sel.all && sel.ids.length <= 1 ? d.entry : null;
  if (e) return <Detail entry={e} busy={busy} back={back} />;
  if (sel.count > 0)
    return (
      <PanelBody>
        <SelectedPanel noun="emails" pageIds={pageIds} total={d.log.total}>
          {({ ids, all }) => (
            <>
              <Form method="post" action={back} className="k-bulk">
                <input type="hidden" name="intent" value="resend" />
                {all ? (
                  <>
                    <input type="hidden" name="all" value="1" />
                    {Object.entries(allFilters(d.filters)).map(([k, v]) => (
                      <input key={k} type="hidden" name={`f_${k}`} value={v} />
                    ))}
                  </>
                ) : (
                  ids.map((id) => <input key={id} type="hidden" name="id" value={id} />)
                )}
                <button type="submit" className="k-bi" disabled={busy}>
                  <KIcon name="mail" size={16} />
                  Send again
                </button>
              </Form>
              <p className="k-sp-note">
                A failed email is tried again as it was; one that was sent goes again as a new copy, to the
                person's current address. Sign-in emails cannot be sent again and are left out.
              </p>
            </>
          )}
        </SelectedPanel>
      </PanelBody>
    );
  return (
    <PanelBody>
      <PanelNone>
        Choose an email to see what happened to it. Tick several to send them again together.
      </PanelNone>
    </PanelBody>
  );
}

function LogTab({ data: d, busy }: { data: LogData; busy: boolean }) {
  const f = d.filters;
  const now = new Date(d.now);
  const location = useLocation();
  const pages = Math.max(1, Math.ceil(d.log.total / PAGE_SIZE));
  // Choosing an email opens the panel if it was folded away; on a tablet it slides over the list.
  useOpenWhenChosen(d.entry?.id);
  // The filters sit behind "Filters"; it says how many are in use (a period other than 30 days counts).
  const extra = [f.kind, f.group].filter(Boolean).length + (f.days !== 30 ? 1 : 0);
  const filtered = extra > 0 || Boolean(f.q || f.status);
  const segments: StripSegment[] = STANDING.map((s) => ({
    key: s.key,
    label: STATUSES[s.key],
    tone: s.tone,
    count: d.standing[s.key],
  }));
  const standing = segments.reduce((n, s) => n + s.count, 0);
  const columns: ListColumn<Row & { name: string; person: string | null }>[] = [
    { header: "Email", main: true, cell: () => null },
    {
      header: "To",
      cell: (r) => (
        <>
          <span className="wrap-anywhere">{r.person ?? r.to}</span>
          {r.person && <span className="k-em2 block">{r.to}</span>}
        </>
      ),
    },
    { header: "When", num: true, cell: (r) => when(r.at, now) },
    {
      header: "Status",
      keep: true,
      cell: (r) => (
        <>
          <StatusPill status={r.status} />
          {r.status === "queued" && r.nextTry && (
            <span className="k-em2 block">next try {timeOnly(r.nextTry)}</span>
          )}
          {r.status === "failed" && (
            <span className="k-em2 block">
              {r.attempts} {r.attempts === 1 ? "try" : "tries"}
            </span>
          )}
          {r.status === "skipped" && r.reason && <span className="k-em2 block">{r.reason}</span>}
        </>
      ),
    },
    { header: "Sent by", wide: true, cell: (r) => r.by },
  ];
  const rows = d.log.rows.map((r) => ({ ...r, person: r.name, name: r.about }));
  return (
    <section aria-label="Email log">
      {(d.sending.waiting > 0 || d.sending.pause) && (
        <div className="k-note mx-4 mb-3" data-sending-note="">
          <SendingWords s={d.sending} limitShown={false} />
        </div>
      )}
      <StandingStrip
        figure={standing}
        noun={standing === 1 ? "email" : "emails"}
        name={`Where the emails of the last ${f.days === 365 ? "12 months" : `${f.days} days`} stand`}
        param="status"
        chosen={f.status}
        segments={segments}
        keep={Object.fromEntries(
          Object.entries({
            tab: "log",
            q: f.q,
            kind: f.kind,
            group: f.group,
            days: f.days === 30 ? "" : String(f.days),
          }).filter(([, v]) => v),
        )}
      />
      <Form
        method="post"
        action="/search-words"
        className="k-ltools"
        role="search"
        aria-label="Find emails"
        preventScrollReset
      >
        <input type="hidden" name="tab" value="log" />
        {f.status && <input type="hidden" name="status" value={f.status} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search by name or email</span>
          <input id="log-q" name="q" type="search" defaultValue={f.q} placeholder="Search by name or email" />
        </label>
        <Popup
          label={
            <>
              <KIcon name="filter" size={16} className="mr-2" />
              Filters{extra ? ` (${extra})` : ""}
            </>
          }
          openerClassName="k-chip"
          title="Filter the log"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="log-status" className="k-label">
                Status
              </label>
              <select id="log-status" name="status" defaultValue={f.status} className="k-select">
                <option value="">Any</option>
                {Object.entries(STATUSES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="log-kind" className="k-label">
                Email
              </label>
              <select id="log-kind" name="kind" defaultValue={f.kind} className="k-select">
                <option value="">Any</option>
                {Object.entries(logLabels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="log-group" className="k-label">
                <Term text={"Group"} />
              </label>
              <select id="log-group" name="group" defaultValue={f.group} className="k-select">
                <option value="">Any</option>
                {d.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="log-days" className="k-label">
                Period
              </label>
              <select id="log-days" name="days" defaultValue={String(f.days)} className="k-select">
                {PERIODS.map((p) => (
                  <option key={p} value={p}>
                    Last {p === 365 ? "12 months" : `${p} days`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri">
              Show
            </button>
          </PopupActions>
        </Popup>
        {d.stats.failed > 0 && (
          <button type="submit" form="retry-all-form" disabled={busy} className="k-chip" data-retry-all="">
            Try {d.stats.failed === 1 ? "the failed one" : `all ${d.stats.failed} failed`} again
          </button>
        )}
        <a
          href={query(f).replace("/admin/notifications?", "/admin/notifications/file?")}
          className="k-chip"
          download
        >
          <KIcon name="download" size={16} className="mr-2" />
          Download as a spreadsheet
        </a>
        <span className="flex-1" />
        <ViewsNav tab="log" />
      </Form>
      {/* Outside the search form, so trying again sends nothing of the search. */}
      <Form
        method="post"
        id="retry-all-form"
        action={`/admin/notifications${withoutSelection(location.search)}`}
      >
        <input type="hidden" name="intent" value="retry-all" />
      </Form>

      <SelectTable
        caption={`Emails, newest first: ${d.log.total} found`}
        one="email"
        rows={rows}
        total={d.log.total}
        columns={columns}
        // The log is newest first: that order is what a log is.
        sort={{ by: "", down: false }}
        second={(r) => `${r.person ?? r.to} · ${when(r.at, now)}`}
        empty={
          <>
            <span>No emails match.</span>
            {filtered && (
              <Link to="/admin/notifications?tab=log" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            )}
          </>
        }
        footer={
          <nav aria-label="Pages of emails" className="k-pager">
            <p>
              {d.log.total === 0
                ? "None"
                : `Showing ${(f.page - 1) * PAGE_SIZE + 1} to ${Math.min(f.page * PAGE_SIZE, d.log.total)} of ${d.log.total.toLocaleString("en-GB")}`}
            </p>
            {pages > 1 && (
              <div className="k-pages">
                {f.page > 1 ? (
                  <Link to={query({ ...f, page: f.page - 1 })}>
                    Previous<span className="sr-only"> page</span>
                  </Link>
                ) : (
                  <span aria-disabled="true">Previous</span>
                )}
                {f.page < pages ? (
                  <Link to={query({ ...f, page: f.page + 1 })}>
                    Next<span className="sr-only"> page</span>
                  </Link>
                ) : (
                  <span aria-disabled="true">Next</span>
                )}
              </div>
            )}
          </nav>
        }
      />
      <p className="k-hint px-4 pt-3">
        The log keeps 12 months. Sign-in emails are logged without their link, so the log can never be used to
        sign in as someone.
      </p>
    </section>
  );
}

type Entry = NonNullable<LogData["entry"]>;

/** One email in the panel: what happened to it, the likely cause of a problem and the email as sent. */
function Detail({ entry: e, busy, back }: { entry: Entry; busy: boolean; back: string }) {
  return (
    <PanelBody
      foot={
        <>
          {e.userId && (
            <Link to={`/admin/people/${e.userId}`} className="k-btn k-btn-pri">
              Correct the email address
            </Link>
          )}
          {e.canResend && (
            <Form method="post" action={back}>
              <input type="hidden" name="intent" value="resend" />
              <input type="hidden" name="id" value={e.id} />
              <button type="submit" className={secondaryButton} disabled={busy}>
                Send again
              </button>
            </Form>
          )}
        </>
      }
    >
      <section aria-label={`Details of ${e.about} to ${e.to}`}>
        <PanelHead title={e.about} sub={e.name ? `${e.name}, ${e.to}` : e.to} />
        <PanelFacts
          facts={[
            { name: "Status", value: <StatusPill status={e.status} /> },
            { name: "Sent by", value: e.by },
            ...(e.subject ? [{ name: "Subject", value: e.subject }] : []),
            ...(e.batch.people > 1
              ? [
                  {
                    name: "Sent with",
                    value: `${e.batch.people - 1} others: ${e.batch.sent} of ${e.batch.people} sent`,
                  },
                ]
              : []),
          ]}
        />
        <h4 className="k-sp-cap">What happened</h4>
        <ol className="k-sp-t list-none space-y-2 whitespace-normal">
          <li>
            {timeOnly(e.at)} Queued: {e.by.toLowerCase()}
          </li>
          {e.tries.map((t, i) => (
            <li key={t.at} className="text-(--badt)">
              {timeOnly(t.at)} Try {i + 1} refused: {t.error}
            </li>
          ))}
          {e.sentAt && <li>{timeOnly(e.sentAt)} Sent</li>}
          {e.status === "failed" && <li>Stopped trying.</li>}
          {e.status === "skipped" && <li>Not sent: {e.reason}</li>}
        </ol>
        {e.cause && (
          <>
            <h4 className="k-sp-cap">Likely cause</h4>
            <p className="k-sp-t">{e.cause}</p>
          </>
        )}
        {e.body && (
          <details className="k-sp-more">
            <summary>
              <KIcon name="chev" size={16} />
              See the email as sent
            </summary>
            <div className="k-sp-t">
              <p className="font-semibold">{e.subject}</p>
              <p>{e.body}</p>
            </div>
          </details>
        )}
      </section>
    </PanelBody>
  );
}
