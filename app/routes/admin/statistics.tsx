import { useMemo } from "react";
import { data, Form, Link, useNavigation } from "react-router";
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
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { REPORT_FIELDS, STATISTICS_URL } from "~/config/statistics";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import {
  buildReport,
  ensureInstallNumber,
  nextReportDue,
  reportText,
  resetInstallNumber,
  type SentReport,
  saveStatisticsChoices,
  sendWeeklyReport,
  sentReports,
  statisticsWaiting,
} from "~/server/statistics.server";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/statistics";

/**
 * Install statistics (decision 32, docs/statistics.md): the two switches, the next report exactly as it would be
 * sent, the reports sent, and the install number. Set-up's first step brings the administrator here, and nothing is
 * sent until they confirm these choices. A settings form of the next-gen look (docs/features/next-gen-look.md, "A
 * settings form"): the switches are rows, and a change is listed in the Changes panel before it is saved.
 */

export const handle: FrameHandle = {
  title: "Install statistics",
  guides: ["ADM-INS-QA-01"],
  frame: { title: "heading", sub: () => "Settings", panel: () => changesPanel(), panelStarts: "folded" },
};

export function meta() {
  return [{ title: "Install statistics | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/statistics"));
  const host = services.statistics ?? { off: false, url: STATISTICS_URL, hosting: "other" as const };
  // The visitor demo keeps nothing a visitor does, so it makes no install number and can send nothing.
  const s = services.demoVisitors
    ? (await loadSettings(services.db, services.siteName)).statistics
    : await ensureInstallNumber(services.db, services.siteName);
  const text = reportText(await buildReport(services.db, host, services.appVersion, services.siteName));
  const sent = await sentReports(services.db);
  const waiting = statisticsWaiting(host, s);
  return {
    statistics: s,
    off: host.off,
    to: host.url.replace(/^https?:\/\//, ""),
    text,
    bytes: new TextEncoder().encode(text).length,
    sent,
    waiting,
    next: waiting ? null : nextReportDue(sent).toISOString(),
  };
}

const FIELDS: SettingFields = {
  on: { label: "Send install statistics", words: onOff },
  more: { label: "Share more", words: onOff },
};

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Record<string, string>; lines: Line[] }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string; changeId?: string | null };

/** A switch is sent as "on" (or "1", as the page sent it before). */
const isOn = (v: FormDataEntryValue | null) => v === "on" || v === "1";

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/statistics"));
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
  if (intent === "reset") {
    const r = await resetInstallNumber(services.db, actor, services.siteName);
    if (!r.ok)
      return data<Result>(
        { stage: "done", ok: false, message: "The install number was not reset." },
        { status: 400 },
      );
    return data<Result>({
      stage: "done",
      ok: true,
      message: "Reset. The next report uses the new install number.",
      changeId: r.changeId,
    });
  }
  if (services.statistics?.off)
    return data<Result>(
      { stage: "done", ok: false, message: "The site's hosting has switched install statistics off." },
      { status: 409 },
    );
  const choices = { on: isOn(form.get("on")), more: isOn(form.get("more")) };
  if (intent === "preview") {
    // Sent before the page's scripts loaded: the page shows what will change, to check before saving.
    const s = (await loadSettings(services.db, services.siteName)).statistics;
    const after = held(choices);
    return data<Result>({ stage: "preview", values: after, lines: describeChanges(FIELDS, held(s), after) });
  }
  const r = await saveStatisticsChoices(services.db, actor, choices, services.siteName);
  if (!r.ok) return data<Result>({ stage: "done", ok: false, message: "Not saved." }, { status: 400 });
  // The first report goes as the choices are confirmed, so it is listed straight away; later ones weekly.
  const sent =
    services.statistics &&
    (await sendWeeklyReport(services.db, services.statistics, services.appVersion, {
      siteName: services.siteName,
    }));
  const said = r.changeId ? "Install statistics saved." : "Nothing had changed, so nothing was saved.";
  return data<Result>({
    stage: "saved",
    message: sent
      ? `${r.changeId ? "Install statistics saved." : "Install statistics confirmed."} ${sent.outcome === "sent" ? "The first report has been sent." : "The first report could not be sent; the site will try again tomorrow."}`
      : said,
    changeId: r.changeId,
  });
}

function held(s: { on: boolean; more: boolean }): Record<string, string> {
  return { on: s.on ? "on" : "", more: s.more ? "on" : "" };
}

const when = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/London",
});
const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/London",
});

function outcome(r: SentReport) {
  if (r.outcome === "sent") return "Sent";
  if (r.outcome === "refused") return `Turned down by Kanati's service (answer ${r.status ?? "unknown"})`;
  return "Kanati's service could not be reached; tried again a day later";
}

function nextWords(next: string | null) {
  if (!next) return null;
  const at = new Date(next);
  return at.getTime() <= Date.now() + 60 * 60 * 1000
    ? "The next report goes within the hour."
    : `The next report goes on or after ${day.format(at)}.`;
}

export default function StatisticsPage({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const { statistics: s, off, sent, waiting } = loaderData;
  const result = actionData as Result | undefined;
  // With the hosting's switch off, the switches show off and cannot be changed.
  const saved = useMemo(() => held({ on: s.on && !off, more: s.more && !off }), [s.on, s.more, off]);
  const draft = useSettingsDraft({
    fields: FIELDS,
    saved,
    start: result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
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
  const changeId = result?.stage === "saved" || result?.stage === "done" ? result.changeId : null;
  const status = waiting ?? nextWords(loaderData.next);

  return (
    <div className="k-page st-page">
      {/* Phones have no top bar: the page's name is here instead. */}
      <PhoneHead title="Install statistics" />
      <p className="st-lead">
        Once a week this site can send Kanati a short report of counts and versions, so that problems
        affecting many sites can be found and fixed. It goes to Kanati's own service, never to anyone else.
      </p>
      <p className="st-lead">
        The report never holds the site's name or web address, your organisation, anyone's name, email or
        record, course titles or content, anything typed, or any password or key. Sizes are given as bands,
        such as 100 to 999 learners, never exact numbers. Kanati keeps each report for 12 months, then only
        the totals. The check for new versions is separate and carries nothing about the site, so it goes on
        working whatever you choose here.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/statistics">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        result={said}
        undo={changeId ? { changeId } : null}
        after={
          <>
            <SettingGroup title="The next report">
              <SettingNote>
                <p>Sent to {loaderData.to}, exactly as shown here.</p>
              </SettingNote>
              <div className="st-row">
                <details data-report-preview="" className="min-w-0 flex-1">
                  <summary className="flex min-h-8 cursor-pointer items-center font-semibold">
                    See exactly what is sent
                  </summary>
                  <p className="mt-2 text-sm">
                    The whole report, character for character ({loaderData.bytes.toLocaleString("en-GB")}{" "}
                    bytes):
                  </p>
                  <pre
                    className="mt-2 rounded-xl bg-(--fill) p-3 font-mono text-sm break-all whitespace-pre-wrap"
                    data-report-text=""
                  >
                    {loaderData.text}
                  </pre>
                </details>
              </div>
              <div className="st-row">
                <details className="min-w-0 flex-1">
                  <summary className="flex min-h-8 cursor-pointer items-center font-semibold">
                    What each part means
                  </summary>
                  <ul className="k-chg mt-1">
                    {REPORT_FIELDS.map((f) => (
                      <li key={f.field} className="flex-col items-start!">
                        <b>
                          <code>{f.field}</code>
                          {f.level === "more" ? " (only with Share more)" : ""}
                        </b>
                        <span>{f.words}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            </SettingGroup>
            <SettingGroup title="Reports sent">
              <SettingNote>
                <p>The last 12, newest first.</p>
              </SettingNote>
              {sent.length === 0 ? (
                <SettingNote>
                  <p>None yet.</p>
                </SettingNote>
              ) : (
                <ul data-reports-sent="">
                  {sent.map((r) => (
                    <li key={r.at} className="st-row">
                      <details className="min-w-0 flex-1">
                        <summary className="flex min-h-8 cursor-pointer flex-wrap items-center gap-x-2 font-semibold">
                          <span>{when.format(new Date(r.at))}</span>
                          <span className="font-normal text-(--ink2)">{outcome(r)}</span>
                        </summary>
                        <pre
                          className="mt-2 rounded-xl bg-(--fill) p-3 font-mono text-sm break-all whitespace-pre-wrap"
                          data-sent-text=""
                        >
                          {r.body}
                        </pre>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </SettingGroup>
            <SettingGroup title="Install number">
              <SettingRow
                label="This site's install number"
                help="A random number that tells one site's reports apart from another's. It says nothing about the site. Reset it to make a new one; later reports cannot be linked to earlier ones."
              >
                <code className="text-sm break-all" data-install-number="">
                  {s.install}
                </code>
              </SettingRow>
              <SettingRow label="A new install number" help="Recorded in the change history.">
                <Form method="post">
                  <button
                    type="submit"
                    name="intent"
                    value="reset"
                    className="k-btn k-btn-alt"
                    disabled={busy}
                  >
                    Reset install number
                  </button>
                </Form>
              </SettingRow>
            </SettingGroup>
          </>
        }
      >
        <SettingGroup title="What the site shares">
          {status && (
            <SettingNote>
              <p data-statistics-status="">{status}</p>
            </SettingNote>
          )}
          <fieldset disabled={off} className="contents">
            <legend className="sr-only">What the site shares</legend>
            <SettingRow
              field="on"
              help="The weekly report: version, hosting, sizes in bands, features and published add-ons. On unless you switch it off."
            >
              <SettingSwitch />
            </SettingRow>
            <SettingRow
              field="more"
              help="Adds how quickly pages answered and how many errors of each kind there were, with no words from the errors. Off unless you switch it on."
            >
              <SettingSwitch />
            </SettingRow>
          </fieldset>
          {/* Until the choices are confirmed nothing is sent; confirming saves them as they are on the page. */}
          {!off && !s.confirmed && (
            <SettingRow label="Your choices" help="The first report goes as you confirm them.">
              <button type="submit" name="intent" value="apply" className="k-btn k-btn-pri" disabled={busy}>
                Confirm these choices
              </button>
            </SettingRow>
          )}
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}
