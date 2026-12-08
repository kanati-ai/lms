import { createContext, type ReactNode, useContext, useId, useState } from "react";
import { Form, Link, useNavigation } from "react-router";
import { GaugeFigure, StackFigure } from "~/components/dash-figures";
import {
  DetailFigure,
  DetailFigures,
  DetailPage,
  DetailSection,
  DetailSummary,
  usePageAction,
  usePageAddress,
} from "~/components/detail-parts";
import { StatusPill as EmailStatus, when as emailWhen } from "~/components/email-ui";
import { FieldInput } from "~/components/field-input";
import { input, secondaryButton } from "~/components/forms";
import { Avatar, CardHead, KIcon, PhoneHead, Tag } from "~/components/kanati";
import { AskFirst, Popup, PopupActions, ReasonField, UndoNote, useRefusalInPopup } from "~/components/popup";
import { Term } from "~/components/term";
import { type FieldDef, RULE_FIELD, showValue } from "~/config/profile-fields";
import { saveSpreadsheet } from "~/lib/outside/sheets";
import type { Device } from "~/server/devices.server";
import type { personEmails } from "~/server/email-log.server";
import type {
  getPerson,
  personActivityData,
  personOverview,
  personPerformance,
  personRecordTab,
} from "~/server/person.server";

/**
 * A person's page (docs/features/person-page.md), shared by administrators and group managers
 * (docs/features/group-managers.md). What each may do is given in `can`; the server checks it again.
 */

export const TABS = [
  ["overview", "Overview"],
  ["performance", "Performance"],
  ["activity", "Activity"],
  ["emails", "Emails"],
  ["record", "Notes and record"],
] as const;
export type Tab = (typeof TABS)[number][0];
export const tabOf = (v: string | null): Tab => (TABS.some(([k]) => k === v) ? (v as Tab) : "overview");

/** A person's place in the trail under the top bar (decision 0026): their name, then any tab after the first. */
export const personTrail = (d: { person: { name: string }; tab: Tab } | undefined) =>
  d
    ? { name: d.person.name, tab: d.tab === "overview" ? undefined : TABS.find(([k]) => k === d.tab)?.[1] }
    : undefined;

export type PersonViewData = {
  tab: Tab;
  person: NonNullable<Awaited<ReturnType<typeof getPerson>>>;
  isMe: boolean;
  flags: string[];
  overview: OverviewData | null;
  performance: PerfData | null;
  activity: ActivityData | null;
  record: RecordData | null;
  published: { id: string; title: string }[];
  types: { key: string; label: string }[];
  /** The page's own address, such as /admin/people/{id}. */
  base: string;
  can: {
    edit: boolean;
    manage: boolean;
    reset: boolean;
    removeCourse: boolean;
    learnersLink: boolean;
    dataProtection: boolean;
    /** View as learner: only for learners (people with no staff rights), never oneself. */
    viewAs?: boolean;
    /**
     * Enrol, change due dates and give exam attempts. Left out means yes; a group manager's own page says no, as the
     * server refuses them too.
     */
    learning?: boolean;
  };
  notesAudience: string;
  /**
   * The profile fields this viewer may see, with the person's values; editable when `canEditFields`, except those
   * `locked` (a field a rule tests, on a group manager's page), which are shown with a note instead.
   */
  fields: { def: FieldDef; value: string; locked?: boolean }[];
  canEditFields: boolean;
  /** Terms and privacy accepted, newest first, and any open request to delete the account (administrators only). */
  policies: { label: string; version: number; acceptedAt: string }[];
  deletionRequest: { requestedAt: string } | null;
  /** Where the person is signed in now, on the activity tab (administrators only). */
  devices?: Device[] | null;
  /** Whether they have set up the second sign-in check (decision 0034), on the activity tab. */
  check?: boolean | null;
  /** The emails sent to them and the ones they turned off, on the emails tab (administrators only). */
  emails?: Awaited<ReturnType<typeof personEmails>> | null;
};

type Shared = PersonViewData & {
  fieldErrors?: Record<string, string>;
  /** The refusal of the last form sent, which the pop-up it came from shows and stays open for. */
  refusal: string | null;
};
const Ctx = createContext<Shared | null>(null);
const useLoader = () => useContext(Ctx) as Shared;

const TZ = "Europe/London";
const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: TZ,
      })
    : "–";
const when = (iso: string) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const today = new Date().toLocaleDateString("en-GB", { timeZone: TZ });
  return d.toLocaleDateString("en-GB", { timeZone: TZ }) === today
    ? `Today, ${time}`
    : `${day(iso)}, ${time}`;
};
const duration = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} m` : `${m} m`;
};
const muted = "text-(--tx2)";
/** A button that opens a pop-up (app/components/popup.tsx). */
const popupButton = "k-btn k-btn-alt";
/** A row heading in a table (the first cell names the row). */
const rowHead =
  "border-t-[0.5px] border-(--sep) py-2 pr-3 text-left text-[0.8125rem] font-normal text-(--tx)";

/** A course's status as a tag. */
function CourseTag({ status, label }: { status: string; label?: string }) {
  const tone =
    status === "Complete"
      ? "ok"
      : status === "Overdue"
        ? "bad"
        : status === "Due soon"
          ? "warn"
          : status === "In progress"
            ? "accent"
            : "plain";
  return <Tag tone={tone}>{label ?? status}</Tag>;
}

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-block h-2 w-full overflow-hidden rounded-full bg-(--fill) align-middle"
    >
      <span
        className="block h-full rounded-full bg-(--acc)"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  );
}

/** The one quiet line about a person beside their name in the top bar, and under it on a phone. */
export function personLine(p: PersonViewData["person"]) {
  return [p.typeLabel, p.groups.map((g) => g.name).join(", "), p.deactivated ? "Deactivated" : ""]
    .filter(Boolean)
    .join(" · ");
}

export function PersonView({
  data: loaderData,
  actionData,
  children,
}: {
  data: PersonViewData;
  actionData?: { message: string; error: boolean; intent?: string; fieldErrors?: Record<string, string> };
  /** What an add-on adds to the page (purchases), after the tab shown. */
  children?: ReactNode;
}) {
  const { person, tab, flags } = loaderData;
  const busy = useNavigation().state !== "idle";
  const inPopup = useRefusalInPopup();
  return (
    <Ctx.Provider
      value={{
        ...loaderData,
        fieldErrors: actionData?.fieldErrors,
        refusal: actionData?.error ? actionData.message : null,
      }}
    >
      <DetailPage>
        {/* Phones have no top bar: the person's name, the line about them and their actions are here instead. */}
        <PhoneHead title={person.name} sub={personLine(person)}>
          <PersonActions d={loaderData} />
        </PhoneHead>
        <DetailSummary
          label={`About ${person.name}`}
          mark={<Avatar name={person.name} />}
          lines={
            <p className="flex flex-wrap items-center gap-1">
              <span className="min-w-0 wrap-anywhere">{person.email}</span>
              <CopyButton text={person.email} label="Copy to the clipboard" />
            </p>
          }
          facts={[
            {
              name: "Status",
              value: person.deactivated ? <Tag>Deactivated</Tag> : <Tag tone="ok">Active</Tag>,
            },
            { name: "User type", value: person.typeLabel },
            {
              name: "Groups",
              value: person.groups.length ? (
                person.groups.map((g, i) => (
                  <span key={g.id}>
                    {i > 0 ? ", " : ""}
                    {loaderData.can.manage ? <Link to={`/admin/groups/${g.id}`}>{g.name}</Link> : g.name}
                  </span>
                ))
              ) : (
                <span className="k-dim">
                  <Term text={"No group"} />
                </span>
              ),
            },
            { name: "Joined", value: day(person.joined) },
            {
              name: "Last signed in",
              value: person.lastSignedIn ? when(person.lastSignedIn) : <span className="k-dim">Never</span>,
            },
          ]}
        />
        {actionData?.intent === "deactivate" && !actionData.error && person.deactivated ? (
          <UndoNote
            key={actionData.message}
            message={`${person.name} is deactivated and can't sign in. Their record is kept.`}
            fields={{ intent: "reactivate" }}
            undoLabel={`Undo: reactivate ${person.name}`}
          />
        ) : (
          actionData?.message &&
          !(actionData.error && inPopup) && (
            <p
              role={actionData.error ? "alert" : "status"}
              className={`k-note ${actionData.error ? "k-note-bad" : "k-note-ok"}`}
            >
              {actionData.message}
            </p>
          )
        )}
        {loaderData.deletionRequest && (
          <div className="k-note k-note-bad relative flex flex-wrap items-center justify-between gap-3">
            <p>
              {person.name} asked for their account to be deleted on{" "}
              {day(loaderData.deletionRequest.requestedAt)}. Delete it under Notes and record, or close the
              request.
            </p>
            <CloseRequest />
          </div>
        )}
        {flags.length > 0 && tab === "overview" && (
          <div className="k-note k-note-warn">
            <h2 className="font-semibold">Needs attention</h2>
            <ul className="mt-1 list-disc pl-5">
              {flags.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        )}
        <nav aria-label="Person views" className="k-seg flex-wrap">
          {TABS.filter(([key]) => key !== "emails" || loaderData.emails !== undefined).map(([key, text]) => (
            <Link
              key={key}
              to={key === "overview" ? "?" : `?tab=${key}`}
              aria-current={tab === key ? "page" : undefined}
            >
              {text}
            </Link>
          ))}
        </nav>
        {loaderData.overview && <Overview data={loaderData.overview} busy={busy} />}
        {loaderData.performance && <Performance data={loaderData.performance} name={person.name} />}
        {loaderData.activity && <Activity data={loaderData.activity} flags={flags} name={person.name} />}
        {loaderData.emails && <EmailsTab data={loaderData.emails} name={person.name} email={person.email} />}
        {loaderData.record && <RecordTab data={loaderData.record} busy={busy} isMe={loaderData.isMe} />}
        {children}
      </DetailPage>
    </Ctx.Provider>
  );
}

/**
 * The person's actions: in the top bar on tablets and computers (the route's `frame.actions`) and in the page's
 * own heading on a phone. Quiet buttons first, then the one main button, Enrol on a course (or, for someone who
 * cannot enrol people, Send a sign-in link). What is used less is behind More, with Deactivate kept apart under a
 * fine line. Each form sends to the page shown, and a refusal is shown in the pop-up it came from.
 */
export function PersonActions({ d }: { d: PersonViewData }) {
  const { person, published, types, can, isMe } = d;
  const busy = useNavigation().state !== "idle";
  const answer = usePageAction<{ message?: string; error?: boolean }>();
  const refusal = answer?.error ? (answer.message ?? null) : null;
  const to = usePageAddress();
  const id = useId();
  const enrol = can.learning !== false;
  const signInLink = (main: boolean) => (
    <Form method="post" action={to}>
      <input type="hidden" name="intent" value="link" />
      <button
        type="submit"
        className={`k-btn ${main ? "k-btn-pri" : "k-btn-alt"}`}
        disabled={busy || person.deactivated}
      >
        Send a sign-in link
      </button>
    </Form>
  );
  return (
    <>
      {enrol && signInLink(false)}
      {can.edit && (
        <Popup label="Edit" openerClassName={popupButton} title={`Edit ${person.name}`} refusal={refusal}>
          <Form method="post" action={to} className="space-y-3">
            <input type="hidden" name="intent" value="edit" />
            <div>
              <label htmlFor={`${id}-name`} className="k-label mb-1">
                Name
              </label>
              <input id={`${id}-name`} name="name" required defaultValue={person.name} className={input} />
            </div>
            <div>
              <label htmlFor={`${id}-email`} className="k-label mb-1">
                Email address
              </label>
              <input
                id={`${id}-email`}
                name="email"
                type="email"
                required
                defaultValue={person.email}
                className={input}
              />
              <p className="k-hint mt-1">Changing the email address signs them out everywhere.</p>
            </div>
            <PopupActions>
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                Save
              </button>
            </PopupActions>
          </Form>
        </Popup>
      )}
      {!isMe && (can.manage || can.viewAs) && (
        <Popup
          label={
            <>
              More<span aria-hidden="true"> ▾</span>
            </>
          }
          openerClassName={popupButton}
          title={`More for ${person.name}`}
          refusal={refusal}
        >
          <div className="space-y-4">
            {can.viewAs && (
              <Form method="post" action={to} reloadDocument className="space-y-1">
                <input type="hidden" name="intent" value="view-as" />
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  <Term text={"View as learner"} />
                </button>
                <p className="k-hint">See the site as {person.name} sees it, without changing anything.</p>
              </Form>
            )}
            {can.manage && (
              <Form method="post" action={to} className="space-y-2">
                <input type="hidden" name="intent" value="type" />
                <label htmlFor={`${id}-type`} className="k-label">
                  User type
                </label>
                <select id={`${id}-type`} name="role" defaultValue={person.role} className="k-select">
                  {types.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <button type="submit" className="k-btn k-btn-alt k-btn-sm" disabled={busy}>
                  Change the user type
                </button>
              </Form>
            )}
            {can.manage && (
              // Done straight away; the page then says so with Undo, which reactivates them (decision 61).
              <Form method="post" action={to} className="k-dp-apart">
                <input type="hidden" name="intent" value={person.deactivated ? "reactivate" : "deactivate"} />
                <button
                  type="submit"
                  className={`k-dp-mi ${person.deactivated ? "" : "k-dp-bad"}`}
                  disabled={busy}
                >
                  {person.deactivated ? "Reactivate" : "Deactivate"} {person.name}
                </button>
                <p className="k-hint mt-1">
                  A deactivated person cannot sign in. Their record is kept. Deleting is under Notes and
                  record.
                </p>
              </Form>
            )}
          </div>
          <PopupActions />
        </Popup>
      )}
      {enrol ? (
        <Popup
          label={<Term text={"Enrol on a course"} />}
          openerClassName="k-btn k-btn-pri"
          title={`Enrol ${person.name}`}
          refusal={refusal}
        >
          <Form method="post" action={to} className="space-y-3">
            <input type="hidden" name="intent" value="enrol" />
            <label htmlFor={`${id}-course`} className="k-label">
              <Term text={"Course"} />
            </label>
            <select id={`${id}-course`} name="courseId" required defaultValue="" className="k-select">
              <option value="" disabled>
                Choose a course…
              </option>
              {published.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <PopupActions>
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                Enrol
              </button>
            </PopupActions>
          </Form>
        </Popup>
      ) : (
        signInLink(true)
      )}
    </>
  );
}

/** Close a request to delete the account, with a note for the record, without deleting it. */
function CloseRequest() {
  const { refusal } = useLoader();
  const busy = useNavigation().state !== "idle";
  return (
    <Popup
      label="Close the request"
      openerClassName="k-btn k-btn-alt k-btn-sm"
      title="Close the request to delete the account"
      intro="The account stays as it is. Say why, for the record."
      refusal={refusal}
    >
      <Form method="post" className="space-y-2">
        <input type="hidden" name="intent" value="close-request" />
        <label htmlFor="close-note" className="k-label">
          Note, for the record
        </label>
        <input id="close-note" name="note" required maxLength={1000} className={input} />
        <PopupActions>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Close the request without deleting
          </button>
        </PopupActions>
      </Form>
    </Popup>
  );
}

type OverviewData = NonNullable<Awaited<ReturnType<typeof personOverview>>>;
function Overview({ data: d, busy }: { data: OverviewData; busy: boolean }) {
  const { person, can, fields } = useLoader();
  const count = (...s: string[]) => d.courses.filter((c) => s.includes(c.status)).length;
  const avg = d.figures.averageExam;
  return (
    <>
      <DetailFigures>
        <DetailFigure
          label={<Term text={"Courses"} />}
          value={d.figures.courses}
          small={`${d.figures.completed} finished`}
        >
          {d.courses.length > 0 && (
            <StackFigure
              label={`Courses: ${d.figures.completed} finished, ${count("In progress", "Due soon")} under way, ${count("Not started")} not started, ${d.figures.overdue} overdue`}
              parts={[
                { key: "done", name: "Finished", value: count("Complete"), colour: "var(--ink)" },
                {
                  key: "on",
                  name: "Under way",
                  value: count("In progress", "Due soon"),
                  colour: "var(--ink2)",
                },
                { key: "new", name: "Not started", value: count("Not started"), colour: "var(--k-dquiet)" },
                { key: "late", name: "Overdue", value: count("Overdue"), colour: "var(--bad)" },
              ]}
            />
          )}
        </DetailFigure>
        <DetailFigure
          label="Overdue"
          value={d.figures.overdue}
          bad={d.figures.overdue > 0}
          cap={d.figures.overdue ? "Past their due date" : "Nothing past its due date"}
        />
        <DetailFigure label="Average exam score">
          <GaugeFigure percent={avg} label={avg === null ? "No exam score yet" : `${avg}%`}>
            {avg === null ? "–" : `${avg}%`}
          </GaugeFigure>
        </DetailFigure>
        <DetailFigure
          label="Time learning"
          value={duration(d.figures.secondsLast30)}
          cap="In the last 30 days"
        />
        <DetailFigure label="CPD hours" value={d.figures.cpdThisYear} cap="This year" />
      </DetailFigures>
      <div className="grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <DetailSection id="courses-h" title={<Term text={"Courses"} />}>
          {d.courses.length === 0 ? (
            <p className="k-dp-p">
              <Term text={"Not enrolled on any course."} />
            </p>
          ) : (
            <table className="k-table">
              <caption className="sr-only">Courses for {person.name}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <Term text={"Course"} />
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col" data-wide>
                    Progress
                  </th>
                  <th scope="col">Due</th>
                  <th scope="col" className="k-tm">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.courses.map((c) => (
                  <tr key={c.enrolmentId}>
                    <td data-main className="font-semibold">
                      {c.title}
                    </td>
                    <td data-keep>
                      {c.status === "Left" ? <Tag>Left</Tag> : <CourseTag status={c.status} />}
                    </td>
                    <td data-wide>{c.percent}%</td>
                    <td>{c.due ? day(c.due) : "–"}</td>
                    <td className="k-tm">
                      {can.learning !== false && <CourseMenu c={c} busy={busy} name={person.name} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </DetailSection>
        <div>
          <DetailSection id="certs-h" title={<Term text={"Certificates"} />}>
            {d.certificates.length === 0 ? (
              <p className="k-dp-p">
                <Term text={"No certificates yet."} />
              </p>
            ) : (
              <ul className="k-dp-rows">
                {d.certificates.map((c) => (
                  <li key={c.id}>
                    <span>
                      <span className="font-semibold">{c.title}</span>
                      <small>
                        {day(c.issuedAt)} · {c.number}
                      </small>
                    </span>
                    <a href={`/certificates/${c.id}`} className="k-pill">
                      PDF<span className="sr-only"> certificate for {c.title}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>
          {fields.length > 0 && (
            <DetailSection id="details-h" title="Details">
              <ProfileDetails />
            </DetailSection>
          )}
        </div>
      </div>
    </>
  );
}

function CourseMenu({ c, busy, name }: { c: OverviewData["courses"][number]; busy: boolean; name: string }) {
  const { can } = useLoader();
  const hidden = (
    <>
      <input type="hidden" name="courseId" value={c.courseId} />
      <input type="hidden" name="enrolmentId" value={c.enrolmentId} />
    </>
  );
  return (
    <details className="k-rmenuwrap" data-k-pop>
      <summary className="k-dots">
        <KIcon name="more" />
        <span className="sr-only">Actions for {c.title}</span>
      </summary>
      <div className="k-popc end w-[18rem] space-y-3">
        {can.learnersLink && (
          <Link to={`/admin/courses/${c.courseId}/learners`} className="k-lnk block min-h-10 content-center">
            <Term text={"Open the course's learners"} />
          </Link>
        )}
        {c.status !== "Left" && (
          <Form method="post" className="space-y-2">
            <input type="hidden" name="intent" value="due" />
            {hidden}
            <label htmlFor={`due-${c.enrolmentId}`} className="k-label">
              Due date for {c.title}
            </label>
            <input
              id={`due-${c.enrolmentId}`}
              name="due"
              type="date"
              defaultValue={c.due?.slice(0, 10) ?? ""}
              className={input}
            />
            <button type="submit" className="k-btn k-btn-alt k-btn-sm" disabled={busy}>
              Save the due date
            </button>
          </Form>
        )}
        {c.exams.map((ex) => (
          <AskFirst
            key={ex.id}
            label={`Give another attempt at ${ex.title}`}
            openerClassName="k-dp-mi"
            title={`Give ${name} another attempt at ${ex.title}?`}
            says="They can take the exam once more. Any reason you give is recorded with it."
            confirm="Give another attempt"
            safe
            fields={{ intent: "attempt", itemId: ex.id }}
            extra={
              <>
                {hidden}
                <ReasonField />
              </>
            }
            disabled={busy}
          />
        ))}
        {/* Resetting and removing are kept apart, last, in red words; resetting asks first, as it always has. */}
        {(can.reset || (c.status !== "Left" && can.removeCourse)) && (
          <div className="k-dp-apart">
            {can.reset && (
              <AskFirst
                label={`Reset progress on ${c.title}`}
                openerClassName="k-dp-mi k-dp-bad"
                title={`Reset ${name}'s progress on "${c.title}"?`}
                says="They start the course again from the beginning. Their earlier record is kept. Any reason you give is recorded with it."
                confirm="Reset progress"
                fields={{ intent: "reset" }}
                extra={
                  <>
                    {hidden}
                    <ReasonField />
                  </>
                }
                disabled={busy}
              />
            )}
            {c.status !== "Left" && can.removeCourse && (
              <Form method="post">
                <input type="hidden" name="intent" value="remove" />
                {hidden}
                <button type="submit" className="k-dp-mi k-dp-bad" disabled={busy}>
                  Remove from {c.title}
                </button>
              </Form>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

type PerfData = NonNullable<Awaited<ReturnType<typeof personPerformance>>>;
function Performance({ data: d, name }: { data: PerfData; name: string }) {
  const { base } = useLoader();
  return (
    <>
      <div className="grid gap-x-8 lg:grid-cols-2">
        <section aria-labelledby="topics-h" className="k-card">
          <CardHead id="topics-h" title={<Term text={"Strengths and gaps across every exam"} />} />
          {d.topics.length === 0 ? (
            <p className="k-dp-p">
              <Term text={"No exam results yet."} />
            </p>
          ) : (
            <table className="k-table mt-1">
              <caption className="sr-only">
                Score by topic for {name}, from their latest attempt at each exam
              </caption>
              <thead>
                <tr>
                  <th scope="col">Topic</th>
                  <th scope="col" className="w-1/3">
                    <span className="sr-only">Bar</span>
                  </th>
                  {/* A person's or group's name can be long: these headings wrap, so the table fits its card. */}
                  <th scope="col" className="whitespace-normal">
                    {name.split(" ")[0]}
                  </th>
                  <th scope="col" className="whitespace-normal">
                    {d.group ? `${d.group} average` : "Group average"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.topics.map((t) => (
                  <tr key={t.name}>
                    <th scope="row" className={rowHead}>
                      {t.name}
                    </th>
                    <td>
                      <Bar value={t.percent ?? 0} label={`${t.percent ?? 0}%`} />
                    </td>
                    <td data-keep className="font-semibold">
                      {t.percent ?? "–"}%
                    </td>
                    <td>{t.group === null ? "–" : `${t.group}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {d.gaps.length > 0 && (
            <p className="k-note k-note-warn mx-(--dp-in) mt-2">
              {d.gaps.join(", ")} {d.gaps.length === 1 ? "is" : "are"} below the pass mark.{" "}
              {d.suggestions.length
                ? `To close the gap, enrol ${name.split(" ")[0]} on ${d.suggestions.map((s) => `"${s.title}"`).join(", ")}, which ${d.gaps.length === 1 ? "covers it" : "cover them"}.`
                : `None of the site's published courses covers ${d.gaps.length === 1 ? "this topic" : "these topics"} yet, so there is nothing to enrol ${name.split(" ")[0]} on for ${d.gaps.length === 1 ? "it" : "them"}.`}
            </p>
          )}
        </section>
        <section aria-labelledby="practice-h" className="k-card">
          <CardHead id="practice-h" title="Practice (knowledge checks)" />
          <div className="k-cb space-y-3">
            {d.practice.answers === 0 ? (
              <p className="text-(--tx2)">No practice answers yet.</p>
            ) : (
              <>
                <p>
                  {d.practice.answers} answers in {d.practice.checks}{" "}
                  {d.practice.checks === 1 ? "check" : "checks"} · {d.practice.firstTime}% right first time
                </p>
                <ul className="space-y-2">
                  {d.practice.topics.map((t) => (
                    <li key={t.name} className="grid grid-cols-[1fr_2fr_3rem] items-center gap-3">
                      <span>{t.name}</span>
                      <Bar value={t.percent} label={`${t.percent}% right`} />
                      <span className="font-semibold">{t.percent}%</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="k-hint">
              Practice never counts towards completion; it shows where someone is struggling before they sit
              an exam.
            </p>
          </div>
        </section>
      </div>
      <section aria-labelledby="attempts-h" className="k-card k-tablecard">
        <CardHead id="attempts-h" title={<Term text={"Exam attempts"} />} />
        {d.attempts.length === 0 ? (
          <p className="k-dp-p">
            <Term text={"No exam attempts yet."} />
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="k-table mt-1">
              <caption className="sr-only">Exam attempts by {name}</caption>
              <thead>
                <tr>
                  {["Exam", "Attempt", "Handed in", "Score", "Result", "Time taken", "Weakest topic"].map(
                    (h) => (
                      <th
                        key={h}
                        scope="col"
                        data-wide={h === "Time taken" || h === "Weakest topic" ? true : undefined}
                      >
                        {h}
                      </th>
                    ),
                  )}
                  <th scope="col">
                    <span className="sr-only">Answers</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.attempts.map((a) => (
                  <tr key={a.id}>
                    <td data-main>
                      {a.course}: {a.exam}
                    </td>
                    <td>
                      {a.number}
                      {a.of ? ` of ${a.of}` : ""}
                      {a.counts ? "" : " (before a reset)"}
                    </td>
                    <td>{a.handedIn ? when(a.handedIn) : "–"}</td>
                    <td>{a.percent ?? "–"}%</td>
                    <td data-keep>
                      {a.passed ? (
                        <CourseTag status="Complete" label="Passed" />
                      ) : (
                        <CourseTag status="Overdue" label="Not passed" />
                      )}
                    </td>
                    <td data-wide>
                      {a.minutes === null ? "–" : `${a.minutes} min`}
                      {a.timedOut ? " (time ran out)" : ""}
                    </td>
                    <td data-wide>{a.weakest || "–"}</td>
                    <td className="whitespace-nowrap pr-[18px]!">
                      <Link to={`${base}/attempts/${a.id}`} className="k-lnk">
                        See answers
                        <span className="sr-only">
                          {" "}
                          for attempt {a.number} at {a.exam}
                        </span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="k-hint k-dp-p pt-2">
          See answers shows exactly the questions and answers of that attempt.
        </p>
      </section>
    </>
  );
}

type ActivityData = NonNullable<Awaited<ReturnType<typeof personActivityData>>>;
/** Where the person is signed in now, with signing out one device or all of them. */
function SignedInNow({ name }: { name: string }) {
  const { devices, check, refusal } = useLoader();
  const busy = useNavigation().state !== "idle";
  if (!devices) return null;
  return (
    <section aria-labelledby="now-h" className="k-card">
      <CardHead id="now-h" title="Signed in now" />
      {devices.length === 0 ? (
        <p className="k-dp-p">Not signed in anywhere.</p>
      ) : (
        <>
          <div className="relative overflow-x-auto">
            <table className="k-table mt-1">
              <caption className="sr-only">Devices {name} is signed in on</caption>
              <thead>
                <tr>
                  {["Device and browser", "Signed in", "Last active"].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                  <th scope="col">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td data-main>{d.device}</td>
                    <td>{when(d.signedInAt)}</td>
                    <td data-keep>{when(d.lastActive)}</td>
                    <td className="pr-[18px]! text-right">
                      <Form method="post">
                        <input type="hidden" name="intent" value="device-sign-out" />
                        <input type="hidden" name="sessionId" value={d.id} />
                        <button
                          type="submit"
                          disabled={busy}
                          aria-label={`Sign out: ${d.device}`}
                          className="min-h-10 px-2 font-semibold whitespace-nowrap text-(--badt)"
                        >
                          Sign out
                        </button>
                      </Form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Form method="post" className="k-cf k-cf-start">
            <input type="hidden" name="intent" value="devices-sign-out" />
            <button type="submit" disabled={busy} className={secondaryButton}>
              Sign out everywhere
            </button>
          </Form>
        </>
      )}
      <p className="k-hint k-dp-p pt-2">
        Signing someone out is recorded in the audit log. Their next sign-in needs a new emailed link.
      </p>
      {check && (
        <div className="k-set border-t-[0.5px] border-(--sep)">
          <div className="k-set-t">
            <span>
              {name} has set up multi-factor authentication (MFA) with an authenticator app. If they lose
              their phone and their backup codes, reset it and they set it up again at their next sign-in.
            </span>
          </div>
          <div className="k-set-c fit">
            <AskFirst
              label="Reset MFA"
              openerClassName={secondaryButton}
              disabled={busy}
              title={`Reset ${name}'s multi-factor authentication?`}
              says="Their authenticator app and backup codes stop working. They set up the app again when they next sign in."
              confirm="Reset MFA"
              fields={{ intent: "check-reset" }}
              refusal={refusal}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function Activity({ data: d, flags, name }: { data: ActivityData; flags: string[]; name: string }) {
  const level = (s: number) =>
    s === 0
      ? ""
      : s < 1800
        ? "bg-[color-mix(in_srgb,var(--acc)_30%,transparent)]"
        : s < 7200
          ? "bg-[color-mix(in_srgb,var(--acc)_62%,transparent)]"
          : "bg-(--acc)";
  const active = d.weeks.filter((w) => w.seconds > 0).length;
  return (
    <div className="grid gap-x-8 lg:grid-cols-2">
      <div>
        <section aria-labelledby="weeks-h" className="k-card">
          <CardHead id="weeks-h" title="Learning activity, last 6 months" />
          <div className="k-cb space-y-3">
            <ol
              aria-label={`Time learning each week: active in ${active} of ${d.weeks.length} weeks`}
              className="flex flex-wrap gap-1"
            >
              {d.weeks.map((w) => (
                <li
                  key={w.start}
                  title={`Week of ${day(w.start)}: ${duration(w.seconds)}`}
                  className={`h-4 w-4 rounded-[4px] bg-(--fill) ${level(w.seconds)}`}
                >
                  <span className="sr-only">
                    Week of {day(w.start)}: {duration(w.seconds)}
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="k-hint">Each square is a week; darker means more time learning.</p>
              {/* The key: what each shade means, so a run of one shade can still be read. */}
              <ul
                aria-label="Key"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75rem] text-(--tx2)"
              >
                {[
                  [0, "None"],
                  [60, "Under 30 min"],
                  [1800, "30 min to 2 h"],
                  [7200, "Over 2 h"],
                ].map(([s, label]) => (
                  <li key={label} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`h-3 w-3 rounded-[3px] bg-(--fill) ${level(s as number)}`}
                    />
                    {label}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <h3 className="k-dp-sh k-dp-st border-t border-(--hair2)">
            <Term text={"Time in each course"} />
          </h3>
          {d.courses.length === 0 ? (
            <p className="k-dp-p">No time recorded yet.</p>
          ) : (
            <table className="k-table">
              <caption className="sr-only">Time {name} has spent in each course</caption>
              <thead>
                <tr>
                  {["Course", "Time", "Sessions", "Last active"].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.courses.map((c) => (
                  <tr key={c.title}>
                    <td data-main>{c.title}</td>
                    <td data-keep>{duration(c.seconds)}</td>
                    <td>{c.sessions}</td>
                    <td>{when(c.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="k-hint k-dp-p pt-2">
            Time counts only while the person is active on a course page; it pauses when the page is idle or
            hidden.
          </p>
        </section>
      </div>
      <div>
        <SignedInNow name={name} />
        <section aria-labelledby="signins-h" className="k-card">
          <CardHead id="signins-h" title="Sign-ins" />
          {d.signIns.length === 0 ? (
            <p className="k-dp-p">No sign-ins recorded yet.</p>
          ) : (
            <table className="k-table mt-1">
              <caption className="sr-only">Recent sign-ins by {name}</caption>
              <thead>
                <tr>
                  {["When", "Device and browser", "What"].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.signIns.map((s) => (
                  // Two sign-ins can share a moment and a kind, so each row is kept apart by its record.
                  <tr key={s.id}>
                    <td>{when(s.at)}</td>
                    <td data-main data-keep>
                      {s.device || "–"}
                    </td>
                    <td>
                      {s.kind === "signed-in"
                        ? "Signed in with an emailed link"
                        : s.kind === "single-sign-on"
                          ? "Signed in through the organisation's own sign-in"
                          : "Sign-in link sent"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="k-hint k-dp-p pt-2">
            Sign-ins and learning time are kept for 2 years, then deleted. No location is recorded.
          </p>
        </section>
        <section aria-labelledby="warn-h" className="k-card">
          <CardHead id="warn-h" title="Warning signs" />
          <div className="k-cb">
            {flags.length === 0 ? (
              <p className="text-(--tx2)">None.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5">
                {flags.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

type RecordData = NonNullable<Awaited<ReturnType<typeof personRecordTab>>>;
function RecordTab({ data: d, busy, isMe }: { data: RecordData; busy: boolean; isMe: boolean }) {
  const { person, base, can, notesAudience, policies, refusal } = useLoader();
  const [confirmText, setConfirmText] = useState("");
  const [sheet, setSheet] = useState("");
  const file = `${base}/file`;
  const first = person.name.split(" ")[0];

  async function exportSheet() {
    setSheet("Making the spreadsheet…");
    try {
      const r = (await (await fetch(file)).json()) as {
        courses: Record<string, unknown>[];
        exams: Record<string, unknown>[];
        topics: Record<string, unknown>[];
        certificates: Record<string, unknown>[];
      };
      const sheetOf = (rows: Record<string, unknown>[], keys: string[], sheetName: string) => ({
        sheet: sheetName,
        data: [
          keys.map((k) => ({ value: k, fontWeight: "bold" as const })),
          ...rows.map((x) => keys.map((k) => ({ value: (x[k] as string | number | null) ?? null }))),
        ],
      });
      await saveSpreadsheet(
        [
          sheetOf(r.courses, ["course", "status", "progress", "due", "completed", "cpdHours"], "Courses"),
          sheetOf(r.exams, ["course", "exam", "attempt", "handedIn", "score", "passed"], "Exams"),
          sheetOf(r.topics, ["topic", "score"], "Topics"),
          sheetOf(r.certificates, ["course", "number", "issued"], "Certificates"),
        ],
        `learning-record-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      setSheet("Spreadsheet made.");
    } catch {
      setSheet("The spreadsheet could not be made. Try again.");
    }
  }

  return (
    <div className="grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div>
        <section aria-labelledby="notes-h" className="k-card">
          <div className="k-ch">
            <h2 id="notes-h" className="k-ct">
              Notes <span className="text-[0.8125rem] font-normal text-(--tx2)">({notesAudience})</span>
            </h2>
          </div>
          <div className="k-cb space-y-3">
            <p className="text-[0.8125rem] text-(--tx2)">
              Notes are part of the person's record: if they ask for a copy of what the site holds about them
              (a subject access request), these notes can be included.
            </p>
            {d.notes.length > 0 && (
              <ul className="space-y-2">
                {d.notes.map((n) => (
                  <li key={n.id} className="rounded-xl bg-(--fill) px-3 py-2">
                    <span className="font-semibold">
                      {n.author}, {day(n.at)}:
                    </span>{" "}
                    <span className="whitespace-pre-line">{n.text}</span>
                  </li>
                ))}
              </ul>
            )}
            <Form method="post" className="space-y-2" key={d.notes.length}>
              <input type="hidden" name="intent" value="note" />
              <label htmlFor="note-text" className="k-label">
                Add a note
              </label>
              <textarea id="note-text" name="text" required rows={3} maxLength={4000} className={input} />
              <button type="submit" className={secondaryButton} disabled={busy}>
                Add
              </button>
            </Form>
          </div>
        </section>
        {policies.length > 0 && (
          <section aria-labelledby="policies-h" className="k-card">
            <CardHead id="policies-h" title="Terms and privacy" />
            <table className="k-table mt-1">
              <caption className="sr-only">Terms and privacy notice accepted by {person.name}</caption>
              <thead>
                <tr>
                  {["Document", "Version", "Accepted"].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {policies.map((p) => (
                  <tr key={p.label + p.version}>
                    <td data-main>{p.label}</td>
                    <td data-keep>{p.version}</td>
                    <td>{when(p.acceptedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <section aria-labelledby="emails-h" className="k-card">
          <CardHead id="emails-h" title={`Emails sent to ${first}`} />
          {d.emails.length === 0 ? (
            <p className="k-dp-p">None yet.</p>
          ) : (
            <table className="k-table mt-1">
              <caption className="sr-only">Emails sent to {person.name}</caption>
              <thead>
                <tr>
                  {["When", "Email", "Status"].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.emails.map((e) => (
                  <tr key={e.at + e.what}>
                    <td>{when(e.at)}</td>
                    <td data-main data-keep>
                      {e.what}
                    </td>
                    <td>
                      {e.status === "sent" ? "Sent" : e.status === "failed" ? "Failed" : "Waiting to send"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section aria-labelledby="changes-h" className="k-card">
          <CardHead id="changes-h" title="Changes made by administrators" />
          <div className="k-cb">
            {d.changes.length === 0 ? (
              <p className="text-(--tx2)">None yet.</p>
            ) : (
              <ul className="space-y-1">
                {d.changes.map((c) => (
                  <li key={c.at + c.what}>
                    <span className={muted}>{when(c.at)}</span> · {c.by} {c.what}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
      <div>
        <section aria-labelledby="whole-h" className="k-card">
          <CardHead id="whole-h" title={`${first}'s whole record`} />
          <div className="k-cb space-y-3">
            <p>Every course, result, certificate and CPD hour, for {first}, their employer or an auditor.</p>
            <fieldset className="flex flex-wrap items-center gap-2">
              <legend className="float-left mr-1 text-(--tx2)">Download as</legend>
              <a href={`${file}?kind=pdf`} className={secondaryButton}>
                PDF
              </a>
              <button type="button" className={secondaryButton} onClick={exportSheet}>
                Spreadsheet
              </button>
              <a href={`${file}?download`} className={secondaryButton}>
                File for AI
              </a>
            </fieldset>
            <p role="status" className="text-(--tx2)">
              {sheet}
            </p>
          </div>
        </section>
        {can.dataProtection && (
          <section aria-labelledby="dp-h" className="k-card">
            <CardHead id="dp-h" title="Data protection" />
            <div className="k-cb space-y-3">
              <p>For a request from {first} to see or delete their data.</p>
              <a href={`${file}?kind=everything`} className={secondaryButton}>
                Export everything we hold
              </a>
              <p className="k-hint">
                A file of all their personal data: account, groups, sign-ins, learning, answers, certificates,
                notes and emails.
              </p>
              {/* Deleting is kept apart, under a fine line, and asks for their email address first. */}
              {!isMe && (
                <div className="k-dp-apart">
                  <Popup
                    label={`Delete ${first}'s account`}
                    openerClassName="k-btn k-btn-alt k-dp-bad"
                    title={`Delete ${person.name}'s account?`}
                    refusal={refusal}
                  >
                    <Form method="post" className="space-y-2">
                      <input type="hidden" name="intent" value="delete" />
                      <p>
                        This removes their name and email address everywhere, everything held about them alone
                        (sign-ins, notes, groups, help requests, certificates) and signs them out. Their
                        learning records are kept without anything that identifies them, so reports still add
                        up. It cannot be undone.
                      </p>
                      <label htmlFor="del-confirm" className="k-label">
                        Type their email address to confirm
                      </label>
                      <input
                        id="del-confirm"
                        name="confirm"
                        autoComplete="off"
                        className={input}
                        value={confirmText}
                        onChange={(e) => setConfirmText(e.target.value)}
                      />
                      <PopupActions>
                        <button
                          type="submit"
                          className="k-btn enabled:bg-[#c42b1f] enabled:text-white"
                          disabled={busy || confirmText.trim().toLowerCase() !== person.email.toLowerCase()}
                        >
                          Delete the account
                        </button>
                      </PopupActions>
                    </Form>
                  </Popup>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/** The person's profile fields in Details, with Edit details for those who may change them. */
function ProfileDetails() {
  const { fields, canEditFields, fieldErrors, refusal, person } = useLoader();
  const busy = useNavigation().state !== "idle";
  if (fields.length === 0) return null;
  return (
    <>
      <dl className="k-sp-kv">
        {fields.map(({ def, value }) => (
          <div key={def.key}>
            <dt>{def.label}</dt>
            <dd>{showValue(def, value) || "–"}</dd>
          </div>
        ))}
      </dl>
      {canEditFields && (
        <div className="k-dp-acts">
          <Popup
            label="Edit details"
            openerClassName="k-btn k-btn-alt k-btn-sm"
            title={`${person.name}'s details`}
            refusal={refusal}
            startOpen={Boolean(fieldErrors)}
          >
            <Form method="post" className="space-y-3">
              <input type="hidden" name="intent" value="fields" />
              {fields.map(({ def, value, locked }) =>
                locked ? (
                  <div key={def.key}>
                    <p className="text-sm font-semibold">{def.label}</p>
                    <p>{showValue(def, value) || "–"}</p>
                    <p className="mt-1 text-xs text-(--tx2)">{RULE_FIELD}</p>
                  </div>
                ) : (
                  <FieldInput key={def.key} field={def} value={value} error={fieldErrors?.[def.key]} />
                ),
              )}
              {fields.some((f) => !f.locked) && (
                <PopupActions>
                  <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                    Save details
                  </button>
                </PopupActions>
              )}
            </Form>
          </Popup>
        </div>
      )}
    </>
  );
}

function EmailsTab({
  data: d,
  name,
  email,
}: {
  data: NonNullable<PersonViewData["emails"]>;
  name: string;
  email: string;
}) {
  const now = new Date();
  return (
    <section aria-labelledby="emails-h" className="k-card">
      <CardHead id="emails-h" title={`Emails to ${name}`}>
        <Link to={`/admin/notifications?tab=log&days=365&q=${encodeURIComponent(email)}`} className="k-lnk">
          Open in the email log
        </Link>
      </CardHead>
      {d.rows.length === 0 ? (
        <p className="k-dp-p">No emails yet.</p>
      ) : (
        <table className="k-table mt-1">
          <caption className="sr-only">Emails sent to {name}, newest first</caption>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Email</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{emailWhen(r.at, now)}</td>
                <td data-main data-keep>
                  {r.about}
                </td>
                <td>
                  <EmailStatus status={r.status} />
                  {r.status === "skipped" && r.reason && <span className="k-em2 block">{r.reason}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="k-dp-p k-dp-ink pt-2">
        <strong className="font-semibold">Turned off by {name.split(" ")[0]}:</strong>{" "}
        {d.off.length ? d.off.join(", ") : "nothing"}
      </p>
    </section>
  );
}

/** Copies a short piece of text (an email address), and says so where screen readers hear it. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <button
        type="button"
        className="inline-grid size-8 place-items-center rounded-full text-(--tx2) hover:bg-(--fill) hover:text-(--tx)"
        aria-label={label}
        title={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          } catch {
            setDone(false);
          }
        }}
      >
        <KIcon name={done ? "tick" : "copy"} size={16} />
      </button>
      <span aria-live="polite" className="sr-only">
        {done ? "Copied" : ""}
      </span>
    </>
  );
}
