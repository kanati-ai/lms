import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { useIconFor } from "~/components/brand-context";
import { PanelDetail, ProviderLink } from "~/components/dash-integration";
import { PickLink, usePicked } from "~/components/dash-pick";
import { deadlineItem, inDays } from "~/components/dash-time";
import { initials, KIcon, type KIconName } from "~/components/kanati";
import { demoEntry, useVisitorDemo } from "~/components/visitor-demo";
import { monthName, periodLabel } from "~/config/when";
import { providerHref } from "~/integrations/dashboard-panel";
import { daysBetween, longDay, weekDay } from "~/lib/dashboard-time";
import { useTerms } from "~/lib/terms";
import type { Attention, Dashboard, Overdue } from "~/server/dashboard.server";

/**
 * Actions: the dashboard's right panel (docs/features/dashboard.md). A list of what needs the person, most
 * urgent first, and under it the thing chosen, with its actions. Choosing a row, a chip on the time line, a tile
 * or a row elsewhere on the page shows that thing here; what is chosen is in the page's address. With nothing
 * chosen it shows the first row.
 */

/** What an action on the dashboard answers with. */
export type Result = {
  ok: boolean;
  message: string;
  /** Nothing was done, and nothing failed: said as plain information, never in red. */
  info?: boolean;
  /** A reminder: the email and how many it goes to, shown before it is sent. */
  confirm?: {
    /** The overdue email, to the people ticked, or Due soon, to the people on a deadline. */
    kind: "overdue" | "dueSoon";
    /** What the panel goes back to on Cancel. */
    item: string;
    count: number;
    subject: string;
    text: string;
    /** Whose email the subject and text are: the first person it goes to. Each gets their own. */
    example?: string;
    /** Who is left out, in words. */
    note?: string;
    enrolments?: string[];
    due?: { courseId: string; day: string; who: "waiting" | "all" };
  };
};

/** One help request waiting, with its time already in words. */
export type HelpItem = {
  id: string;
  name: string;
  place: string;
  question: string;
  /** Their latest message, in full. */
  latest: string;
  messages: number;
  when: string;
};

/** The help requests waiting, with their times already in words. */
export type HelpWaiting = {
  count: number;
  waited: string;
  items: HelpItem[];
};

export type NeedsData = { d: Dashboard; help: HelpWaiting | null; quarter: number };

/** Where the dashboard's forms send: the page's own address, keeping what is chosen. */
const ACTION = (item: string) => `/admin?index&item=${encodeURIComponent(item)}`;
/** The key the page and the panel share, so each can show what an action in the panel answered. */
export const ACTIONS_KEY = "dashboard-actions";

/** Opens a new Claude chat with the request typed in (not sent), for sites the hosted installer built. */
const UPDATE_IN_CLAUDE = "https://claude.ai/new?q=Update%20Kanati%20LMS";

const TZ = "Europe/London";
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ });
const fullDay = (iso: string) =>
  iso
    ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** The first few of a list of names, then how many more. */
function someOf(names: string[], most = 2): string {
  const unique = [...new Set(names)];
  const shown = unique.slice(0, most).join(", ");
  return unique.length > most ? `${shown} and ${unique.length - most} more` : shown;
}

const WORDS: Record<
  Exclude<Attention["key"], "integration">,
  { one: string; many: string; icon: KIconName; red?: boolean }
> = {
  overdue: { one: "person overdue on a course", many: "people overdue on courses", icon: "clock", red: true },
  flagged: { one: "exam attempt flagged", many: "exam attempts flagged", icon: "flag" },
  deletion: { one: "request to delete an account", many: "requests to delete an account", icon: "person" },
  certificates: {
    one: "certificate expiring in the next 30 days",
    many: "certificates expiring in the next 30 days",
    icon: "record",
  },
  reviews: { one: "course waiting for your review", many: "courses waiting for your review", icon: "check" },
  changes: {
    one: "course sent back with changes asked for",
    many: "courses sent back with changes asked for",
    icon: "check",
  },
  approved: {
    one: "course approved, ready to publish",
    many: "courses approved, ready to publish",
    icon: "check",
  },
  emails: { one: "email failed to send", many: "emails failed to send", icon: "mail", red: true },
  update: {
    one: "new version of Kanati LMS available",
    many: "new versions of Kanati LMS available",
    icon: "download",
  },
  withdrawn: {
    one: "add-on on this site has been withdrawn",
    many: "add-ons on this site have been withdrawn",
    icon: "addon",
  },
};

/** The line under a row: what it is about. */
function about(a: Attention): string {
  switch (a.key) {
    case "integration":
      return a.detail;
    case "overdue":
      return someOf(a.items.map((i) => i.course));
    case "flagged":
      return someOf(
        a.items.map((i) => `${i.name}, ${i.course}`),
        1,
      );
    case "deletion":
      return someOf(a.items.map((i) => i.name));
    case "certificates":
      return someOf(a.items.map((i) => i.course));
    case "reviews":
      return someOf(
        a.items.map((i) => `${i.course}, round ${i.round}`),
        1,
      );
    case "changes":
      return someOf(
        a.items.map((i) => `${i.course}, ${plural(i.open, "comment", "comments")} open`),
        1,
      );
    case "approved":
      return someOf(
        a.items.map((i) => `${i.course}, round ${i.round}`),
        1,
      );
    case "emails":
      return someOf(
        a.items.map((i) => `${i.kind} to ${i.to}`),
        1,
      );
    case "update":
      return `${a.urgent ? "Security fix. " : ""}Newest ${a.items[0]?.version ?? ""}, released ${fullDay(a.items[0]?.date ?? "")}. This site runs ${a.running}`;
    case "withdrawn":
      return someOf(a.items.map((i) => i.name));
  }
}

type Row = {
  item: string;
  /** What the row is, for the tests and the demo's tours. */
  name: string;
  icon: KIconName;
  /** Red for people overdue and things that failed; neutral otherwise (one review takes its course's colour). */
  mark: "red" | "plain";
  title: string;
  sub: string;
  /** How long it has waited, short for the eye and as a sentence for a screen reader (none when the line says it). */
  age?: { short: string; long?: string };
};

/** The item an integration's row is in the panel. */
const integrationItem = (id: string) => `int:${id}`;

/** How many days ahead a deadline shows in Actions, while someone on it can still be reminded. */
export const DEADLINE_DAYS = 7;
/** At most this many deadlines are rows at once; the others are on the time line. */
const DEADLINE_ROWS = 3;

/**
 * Deadlines in the next week with someone still to finish who has not been reminded in the last day, for people
 * who may remind them: each a row, soonest first, chosen as a deadline on the time line is.
 */
function deadlineRows(d: Dashboard): Row[] {
  const time = d.time;
  if (!time || !d.shortcuts.people) return [];
  return time.deadlines
    .filter((x) => daysBetween(time.today, x.day) <= DEADLINE_DAYS && x.toRemind.all > 0)
    .slice(0, DEADLINE_ROWS)
    .map((x) => ({
      item: deadlineItem(x),
      name: "deadline",
      icon: "calendar",
      mark: "plain",
      title: `${plural(x.people, "person", "people")} due ${inDays(time.today, x.day)}`,
      sub: `${x.title}, ${longDay(x.day)}. ${
        x.toRemind.all === x.people
          ? "Not reminded yet"
          : `${x.toRemind.all.toLocaleString("en-GB")} not reminded yet`
      }`,
    }));
}

/** How many things need the person: one for each row. */
export function needsCount({ d, help }: Pick<NeedsData, "d" | "help">): number {
  return d.attention.length + deadlineRows(d).length + (help && help.count > 0 ? 1 : 0) + (d.ready ? 1 : 0);
}

function useRows({ d, help }: NeedsData): Row[] {
  const { t } = useTerms();
  const rows: Row[] = d.attention.map((a): Row => {
    if (a.key === "integration")
      return {
        item: integrationItem(a.id),
        name: a.id,
        icon: "settings",
        mark: a.tone === "red" ? "red" : "plain",
        title: `${a.count.toLocaleString("en-GB")} ${a.count === 1 ? a.one : a.many}`,
        sub: a.detail,
      };
    const words = WORDS[a.key];
    const oldest = a.key === "overdue" ? Math.max(0, ...a.items.map((i) => i.days)) : 0;
    return {
      item: a.key,
      name: a.key,
      icon: words.icon,
      mark: words.red ? "red" : "plain",
      title: t(
        a.key === "overdue"
          ? // The real figures: how many people, on how many courses.
            `${plural(a.count, "person", "people")} overdue on ${plural(a.courses, "course", "courses")}`
          : `${a.count.toLocaleString("en-GB")} ${a.count === 1 ? words.one : words.many}`,
      ),
      sub: t(about(a)),
      age: oldest
        ? {
            short: plural(oldest, "day", "days"),
            long: `The longest overdue for ${plural(oldest, "day", "days")}.`,
          }
        : undefined,
    };
  });
  rows.push(...deadlineRows(d));
  if (help && help.count > 0) {
    const one = help.count === 1 ? help.items[0] : undefined;
    rows.push({
      item: "help",
      name: "help",
      icon: "messages",
      mark: "plain",
      title: one
        ? `${one.name} asked for help`
        : `${plural(help.count, "help request", "help requests")} waiting`,
      sub: one?.question || `The oldest has waited ${help.waited}`,
      // With several, the line under the row already says how long the oldest has waited.
      age: help.waited
        ? {
            short: help.waited === "a moment" ? "just now" : help.waited,
            long: one ? `Asked ${help.waited} ago.` : undefined,
          }
        : undefined,
    });
  }
  if (d.ready) {
    const done = d.ready.filter((c) => c.done).length;
    rows.push({
      item: "ready",
      name: "ready",
      icon: "flag",
      mark: "plain",
      title: "Getting the site ready",
      sub: `${done} of ${d.ready.length} done`,
    });
  }
  return rows;
}

// ---- The parts every detail is made of ----

type Detail = {
  title: string;
  /** One line under the title. */
  sub?: ReactNode;
  body?: ReactNode;
  /** The one main button, then any others. */
  actions?: ReactNode;
  /** Where its figures come from. */
  more?: { to: string; label: string };
  /** Set on the detail's own box, for the tests and the demo's tours. */
  id?: string;
};

const main = "k-btn k-btn-pri";
const other = "k-btn k-btn-alt";

/** A list of rows: a name or link, a line under it, and something short at the right. */
function Lines({ items }: { items: { key: string; main: ReactNode; sub?: ReactNode; side?: ReactNode }[] }) {
  return (
    <ul className="k-ny-lines">
      {items.map((i) => (
        <li key={i.key}>
          <span className="k-ny-l1">
            {i.main}
            {i.sub ? <small>{i.sub}</small> : null}
          </span>
          {i.side ? <span className="k-ny-side">{i.side}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Figures as bars: a name, a bar and the figure in words. */
function Bars({
  items,
  max = 100,
}: {
  items: { label: string; value: number; text: string }[];
  max?: number;
}) {
  return (
    <ul className="k-ny-bars">
      {items.map((i) => (
        <li key={i.label}>
          <span>{i.label}</span>
          <b>{i.text}</b>
          <i aria-hidden="true">
            <i style={{ width: `${(i.value / Math.max(1, max)) * 100}%` }} />
          </i>
        </li>
      ))}
    </ul>
  );
}

const reminded = (o: Overdue) =>
  o.emailFailed
    ? "email failed"
    : o.reminded === 0
      ? "not reminded"
      : o.reminded === 1
        ? "reminded once"
        : o.reminded === 2
          ? "reminded twice"
          : `reminded ${o.reminded} times`;

/** People overdue: who, on what, by how long and whether they have been reminded; with a box to tick each. */
function OverdueList({ items, tick = false }: { items: Overdue[]; tick?: boolean }) {
  return (
    <ul className="k-ny-lines" aria-label="People overdue">
      {items.map((o) => (
        <li key={o.enrolmentId}>
          {tick && (
            <input
              type="checkbox"
              name="enrolment"
              value={o.enrolmentId}
              defaultChecked
              aria-label={`Choose ${o.name}, ${o.course}`}
              className="k-check k-ny-tick"
            />
          )}
          <span className="k-ny-l1">
            <Link to={`/admin/people/${o.userId}`}>{o.name}</Link>
            <small>
              {o.course}
              {o.groups ? ` · ${o.groups}` : ""}
            </small>
            <small className={o.emailFailed ? "k-ny-bad" : undefined}>
              {reminded(o)}
              <span className="sr-only">.</span>
            </small>
          </span>
          {/* Red always comes with the word: how long overdue, said in full. */}
          <span className="k-ny-side k-ny-bad">{plural(o.days, "day", "days")} overdue</span>
        </li>
      ))}
    </ul>
  );
}

const RANGES = [
  { key: "weeks", label: "Weeks", note: "Courses finished each week" },
  { key: "months", label: "Months", note: "Courses finished each month" },
  { key: "quarters", label: "Year", note: "Courses finished each quarter of this year" },
] as const;

/** Courses finished by week, by month or by quarter of this year: a bar and its figure for each. */
function Completions({
  finished,
  quarter,
}: {
  finished: NonNullable<Dashboard["overview"]>["finished"];
  quarter: number;
}) {
  const { t } = useTerms();
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("weeks");
  const chosen = RANGES.find((r) => r.key === range) ?? RANGES[0];
  const bars = finished[range].map((b) => ({ ...b, label: periodLabel(b.from, range) }));
  const now = range === "quarters" ? quarter : bars.length - 1;
  return (
    <section aria-labelledby="completions-title" className="k-ny-part">
      <div className="k-ny-parth">
        <h4 id="completions-title">Completions</h4>
        {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons that choose the period, not a form's set of fields */}
        <div className="k-seg" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <p className="k-ny-note">{t(chosen.note)}</p>
      <ul className="k-ny-bars" data-now={now}>
        {bars.map((b, i) => (
          <li key={b.from} data-on={i === now ? "" : undefined}>
            <span>{b.label}</span>
            <b>{b.n.toLocaleString("en-GB")}</b>
            <i aria-hidden="true">
              <i style={{ width: `${(b.n / Math.max(1, ...bars.map((x) => x.n))) * 100}%` }} />
            </i>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- What each thing shows ----

/** What the details are drawn with: the site's own words, the demo's locks and the panel's one way to send. */
type Drawing = {
  t: (text: string) => string;
  visitors: boolean;
  /** The panel's forms all send through this, so a form keeps its place whichever thing is showing. */
  f: ReturnType<typeof useFetcher<Result>>;
  /** Replies typed and not yet sent, by request, so moving between requests loses none. */
  drafts: Drafts;
};
/** Replies typed and not sent, by request; and the request whose reply is being sent. */
type Drafts = { text: Record<string, string>; sending: string | null };

/**
 * The box to reply to a help request in the panel. An empty reply is stopped here, with "Write your reply." beside
 * the box: nothing is sent, so the server never has to refuse it.
 */
function ReplyForm({
  f,
  drafts,
  requestId,
  page,
  first,
}: {
  f: Drawing["f"];
  drafts: Drafts;
  requestId: string;
  page: string;
  first: string;
}) {
  const [missing, setMissing] = useState(false);
  return (
    <f.Form
      method="post"
      action={page}
      id="help-reply-form"
      // The site says what is missing beside the box, in its own words, not the browser's bubble.
      noValidate
      className="k-ny-reply"
      onSubmit={(e) => {
        const box = e.currentTarget.elements.namedItem("message");
        if (box instanceof HTMLTextAreaElement && !box.value.trim()) {
          e.preventDefault();
          setMissing(true);
          box.focus();
          return;
        }
        drafts.sending = requestId;
      }}
    >
      <input type="hidden" name="intent" value="reply" />
      <label htmlFor="help-reply" className="k-ny-label">
        Reply to {first}
      </label>
      <textarea
        id="help-reply"
        name="message"
        rows={4}
        maxLength={4000}
        required
        className="k-field"
        aria-invalid={missing || undefined}
        aria-describedby={missing ? "help-reply-need" : undefined}
        data-request={requestId}
        defaultValue={drafts.text[requestId] ?? ""}
        onChange={(e) => {
          drafts.text[requestId] = e.target.value;
          if (missing && e.target.value.trim()) setMissing(false);
        }}
      />
      {missing && (
        <p id="help-reply-need" className="k-err" role="alert">
          Write your reply.
        </p>
      )}
    </f.Form>
  );
}

function detailOf(item: string | null, data: NeedsData, drawing: Drawing): Detail | null {
  const { t, visitors, f, drafts } = drawing;
  const busy = f.state !== "idle";
  const { d, help, quarter } = data;
  if (!item) return null;
  const n = (v: number) => v.toLocaleString("en-GB");

  // A help request, to read and reply to without leaving the dashboard: the reply goes through the request's own
  // page, with its checks, notifications and audit. One request waiting shows here when its row is chosen; with
  // several, each is chosen from the list.
  const one = item === "help" && help?.count === 1 ? help.items[0] : undefined;
  const request =
    one ?? (item.startsWith("help:") ? help?.items.find((r) => `help:${r.id}` === item) : undefined);
  // A request just answered has gone: the panel stays with help requests and shows the next one waiting.
  if (!request && item.startsWith("help:") && help && help.count > 0) return detailOf("help", data, drawing);
  if (request) {
    const first = request.name.split(/\s+/)[0] || request.name;
    const page = `/admin/help-requests/${request.id}`;
    return {
      title: request.name,
      sub: `Asked ${request.when}${request.place ? `, from ${request.place}` : ""}.`,
      id: "help-request",
      body: (
        <>
          <p className="k-ny-label">{request.messages > 1 ? "Their latest message" : "Their question"}</p>
          <p className="k-ny-bub">{request.latest}</p>
          {request.messages > 1 && (
            <p className="k-ny-note">
              {request.messages} messages in all.{" "}
              <Link to={page} className="k-ny-tlink">
                See them all
              </Link>
            </p>
          )}
          {/* Keyed by the request, so words typed for one never show in the box for another. */}
          <ReplyForm
            key={request.id}
            f={f}
            drafts={drafts}
            requestId={request.id}
            page={page}
            first={first}
          />
        </>
      ),
      actions: (
        <>
          <button type="submit" form="help-reply-form" className={main} disabled={busy}>
            Send reply
          </button>
          <Link className={other} to={page}>
            Open the request
          </Link>
        </>
      ),
      more: { to: "/admin/help-requests", label: "All help requests" },
    };
  }

  if (item === "help" && help && help.count > 0) {
    return {
      title: `${plural(help.count, "help request", "help requests")} waiting`,
      sub: `The oldest has waited ${help.waited}. Choose one to read it and reply here.`,
      id: "help-waiting",
      body: (
        <ul className="k-ny-reqs">
          {help.items.map((r) => (
            <li key={r.id}>
              <PickLink item={`help:${r.id}`}>
                <span aria-hidden="true" className="k-avt k-avt-n">
                  {initials(r.name)}
                </span>
                <span className="k-ny-l1">
                  <span className="k-ny-who">
                    <b>{r.name}</b>
                    <small>{r.when}</small>
                  </span>
                  {r.question && <span>{r.question}</span>}
                  {r.place && <small>From {r.place}</small>}
                </span>
              </PickLink>
            </li>
          ))}
        </ul>
      ),
      actions: (
        <Link className={main} to="/admin/help-requests">
          Open Help requests
        </Link>
      ),
      more: { to: "/admin/help-requests", label: "All help requests" },
    };
  }

  if (item === "ready" && d.ready) {
    const checks = d.ready;
    const done = checks.filter((c) => c.done).length;
    const next = checks.find((c) => !c.done);
    if (next)
      return {
        title: "Getting the site ready",
        sub: `${done} of ${checks.length} steps done. This goes away when all ${checks.length} are.`,
        id: "site-ready",
        body: (
          <ol className="k-ny-steps" aria-label="The steps">
            {checks.map((c) => (
              <li key={c.label} data-step={c.done ? "done" : c === next ? "next" : "left"}>
                <span className="k-ny-tick2" aria-hidden="true">
                  {c.done && <KIcon name="tick" size={16} />}
                </span>
                {c.done ? (
                  <span>
                    {c.label}
                    <span className="sr-only"> (done)</span>
                  </span>
                ) : c === next ? (
                  <span>
                    {c.label}
                    <span className="sr-only"> (next)</span>
                  </span>
                ) : (
                  <Link to={c.to} {...demoEntry(visitors, c.to)}>
                    {c.label}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        ),
        actions: (
          // The step is named in the list above; a short label keeps the button one line high in the panel (DH3).
          <Link
            className={main}
            to={next.to}
            aria-label={`Start: ${next.label}`}
            {...demoEntry(visitors, next.to)}
          >
            Start
          </Link>
        ),
      };
  }

  if (item.startsWith("int:")) {
    const a = d.attention.find((x) => x.key === "integration" && integrationItem(x.id) === item);
    if (a?.key === "integration")
      return {
        title: `${n(a.count)} ${a.count === 1 ? a.one : a.many}`,
        sub: a.detail,
        actions: (
          <Link className={main} to={a.href}>
            {a.go}
          </Link>
        ),
      };
  }

  if (item.startsWith("due:")) {
    const due = d.time?.deadlines.find((x) => deadlineItem(x) === item);
    if (due && d.time) {
      const waiting = due.people - due.started;
      const learners = `/admin/courses/${due.courseId}/learners`;
      const reminded = new Set(due.reminded);
      const list = (people: { userId: string; name: string }[], label: string, left: number) => (
        <>
          <p className="k-ny-label">{label}</p>
          <Lines
            items={people.map((p) => ({
              key: p.userId,
              main: <Link to={`/admin/people/${p.userId}`}>{p.name}</Link>,
              side: reminded.has(p.userId) ? "reminded today" : undefined,
            }))}
          />
          {left > people.length && <p className="k-ny-note">and {n(left - people.length)} more</p>}
        </>
      );
      // Remind: those who have not started (the main button, as they are furthest behind), or everyone still to
      // finish, counting only those a reminder would reach now (anyone reminded in the last day is left out). Only
      // people who may manage people send reminders; others see who is due.
      const fresh = due.toRemind;
      const remind = (who: "waiting" | "all", count: number, primary: boolean) => (
        <button
          type="submit"
          form="due-form"
          name="who"
          value={who}
          className={primary ? main : other}
          disabled={busy}
        >
          {count === 1
            ? // One person: named, as the list above names them.
              `Remind ${
                (who === "waiting" ? due.waiting : [...due.waiting, ...due.partWay]).find(
                  (p) => !reminded.has(p.userId),
                )?.name ?? "them"
              }`
            : who === "waiting"
              ? `Remind the ${n(count)} who have not started`
              : count === due.people
                ? `Remind all ${n(count)} still to finish`
                : `Remind the ${n(count)} still to finish`}
        </button>
      );
      const canRemind = d.shortcuts.people && fresh.all > 0;
      const allReminded = d.shortcuts.people && fresh.all === 0;
      return {
        title: due.title,
        sub: `${plural(due.people, "person is", "people are")} due on ${longDay(due.day)}, ${inDays(d.time.today, due.day)}. ${
          due.started === 0
            ? "Nobody has started."
            : due.started === due.people
              ? "All of them have started."
              : `${n(due.started)} ${due.started === 1 ? "has" : "have"} started.`
        }`,
        id: "due-detail",
        body: (
          <>
            {waiting > 0 && list(due.waiting, "Not started", waiting)}
            {due.started > 0 && list(due.partWay, "Part-way through", due.started)}
            {allReminded && (
              <p className="k-ny-note">
                Everyone on this deadline was reminded about it in the last day. They can be reminded again
                tomorrow.
              </p>
            )}
            {canRemind && (
              <f.Form method="post" action={ACTION(item)} id="due-form">
                <input type="hidden" name="intent" value="remind-due-check" />
                <input type="hidden" name="courseId" value={due.courseId} />
                <input type="hidden" name="day" value={due.day} />
                <p className="k-ny-note">
                  Remind shows the email before it is sent. Anyone reminded about this course in the last day
                  is left out.
                </p>
              </f.Form>
            )}
          </>
        ),
        actions: canRemind ? (
          <>
            {fresh.waiting > 0 ? remind("waiting", fresh.waiting, true) : remind("all", fresh.all, true)}
            {fresh.waiting > 0 && fresh.all > fresh.waiting && remind("all", fresh.all, false)}
          </>
        ) : (
          <Link className={main} to={learners}>
            {t("See the course's learners")}
          </Link>
        ),
        more: canRemind ? { to: learners, label: t("See the course's learners") } : undefined,
      };
    }
  }

  const a = d.attention.find((x) => x.key === item);
  if (a && a.key !== "integration") {
    switch (a.key) {
      case "overdue": {
        const more = {
          to: "/admin/reports?report=learners&status=Overdue",
          label: t("See everyone overdue in the Learners report"),
        };
        const sub = t(
          `${plural(a.count, "person is", "people are")} overdue on ${plural(a.courses, "course", "courses")}.`,
        );
        // Someone who may only see reports reads the list here and acts in the Learners report, its main button.
        if (!a.canMove)
          return {
            title: "People overdue",
            sub,
            body: <OverdueList items={a.items} />,
            actions: (
              <Link className={main} to={more.to}>
                {more.label}
              </Link>
            ),
          };
        return {
          title: "People overdue",
          sub,
          more,
          body: (
            <f.Form method="post" action={ACTION("overdue")} id="overdue-form">
              <OverdueList items={a.items} tick />
              <div className="k-ny-due">
                <label htmlFor="due-days">New due date for those ticked:</label>
                <select id="due-days" name="days" defaultValue="14" className="k-select">
                  <option value="7">7 days from today</option>
                  <option value="14">14 days from today</option>
                  <option value="30">30 days from today</option>
                </select>
                <button type="submit" name="intent" value="move-due" className={other} disabled={busy}>
                  Set the new due date
                </button>
              </div>
              <p className="k-ny-note">
                Remind them shows the email before it is sent. Each action is recorded in the audit log.
              </p>
            </f.Form>
          ),
          actions: (
            <>
              <button
                type="submit"
                form="overdue-form"
                name="intent"
                value="remind-check"
                className={main}
                disabled={busy}
              >
                Remind them
              </button>
              <button
                type="submit"
                form="overdue-form"
                name="intent"
                value="leads"
                className={other}
                disabled={busy}
              >
                {t("Email their group leads")}
              </button>
            </>
          ),
        };
      }
      case "flagged":
        return {
          title: `${plural(a.count, "exam attempt", "exam attempts")} flagged for a check`,
          body: (
            <Lines
              items={a.items.map((i) => ({
                key: i.attemptId,
                main: (
                  <Link to={`/admin/people/${i.userId}/attempts/${i.attemptId}`}>
                    {i.name}, {i.course}
                  </Link>
                ),
                side: shortDate(i.at),
              }))}
            />
          ),
          actions: (
            <Link className={main} to="/admin/reports/integrity">
              Open the integrity report
            </Link>
          ),
        };
      case "deletion":
        return {
          title: "Asked for their account to be deleted",
          body: (
            <Lines
              items={a.items.map((i) => ({
                key: i.userId,
                main: <Link to={`/admin/people/${i.userId}`}>{i.name}</Link>,
                side: `asked ${shortDate(i.at)}`,
              }))}
            />
          ),
          actions: (
            <Link className={main} to="/admin/people">
              Open People
            </Link>
          ),
        };
      case "certificates":
        return {
          title: "Certificates expiring in the next 30 days",
          body: (
            <Lines
              items={a.items.map((i) => ({
                key: i.userId + i.course,
                main: <Link to={`/admin/people/${i.userId}`}>{i.name}</Link>,
                sub: i.course,
                side: `expires ${shortDate(i.at)}`,
              }))}
            />
          ),
        };
      case "reviews": {
        const [only] = a.items.length === 1 ? a.items : [];
        return {
          title: "Waiting for your review",
          body: (
            <Lines
              items={a.items.map((i) => ({
                key: i.courseId + i.round,
                main: (
                  <Link to={`/admin/courses/${i.courseId}/review`}>
                    {i.course}, round {i.round}
                  </Link>
                ),
                side: `closes ${shortDate(i.at)}`,
              }))}
            />
          ),
          actions: only ? (
            <Link className={main} to={`/admin/courses/${only.courseId}/review`}>
              Open the review
            </Link>
          ) : (
            <Link className={main} to="/admin/reviews">
              Open Reviews
            </Link>
          ),
          more: only ? { to: "/admin/reviews", label: "Open Reviews" } : undefined,
        };
      }
      case "changes": {
        const [only] = a.items.length === 1 ? a.items : [];
        return {
          title: "Changes asked for",
          body: (
            <Lines
              items={a.items.map((i) => ({
                key: i.courseId + i.round,
                main: (
                  <Link to={`/admin/courses/${i.courseId}/review`}>
                    {i.course}, round {i.round}
                  </Link>
                ),
                sub: `${plural(i.open, "comment", "comments")} open`,
                side: `back ${shortDate(i.at)}`,
              }))}
            />
          ),
          actions: (
            <Link className={main} to={`/admin/courses/${(only ?? a.items[0])?.courseId}/review`}>
              Read the comments
            </Link>
          ),
          more: only
            ? { to: `/admin/courses/${only.courseId}`, label: "Open the course builder" }
            : undefined,
        };
      }
      case "approved": {
        const first = a.items[0];
        return {
          title: "Approved, ready to publish",
          body: (
            <Lines
              items={a.items.map((i) => ({
                key: i.courseId + i.round,
                main: <Link to={`/admin/courses/${i.courseId}?stage=publish`}>{i.course}</Link>,
                sub: `Every reviewer approved it in round ${i.round}`,
                side: `approved ${shortDate(i.at)}`,
              }))}
            />
          ),
          actions: (
            <Link className={main} to={`/admin/courses/${first?.courseId}?stage=publish`}>
              Publish {a.items.length === 1 ? "it" : first?.course}
            </Link>
          ),
          more: first
            ? { to: `/admin/courses/${first.courseId}/review?at=decision`, label: "See the reviewers' notes" }
            : undefined,
        };
      }
      case "emails":
        return {
          title: "Emails that failed to send",
          body: (
            <Lines
              items={a.items.map((i) => ({
                key: i.id,
                main: `${i.kind} to ${i.to}`,
                sub: i.error || "no reason given",
              }))}
            />
          ),
          actions: (
            <f.Form method="post" action={ACTION("emails")} className="contents">
              <input type="hidden" name="intent" value="retry-emails" />
              <button type="submit" className={main} disabled={busy}>
                Try them all again
              </button>
            </f.Form>
          ),
          more: { to: "/admin/notifications?tab=log&status=failed", label: "See them in the email log" },
        };
      case "update":
        return {
          title: `Kanati LMS ${a.items[0]?.version ?? ""} is available. This site runs ${a.running}.`,
          sub: a.urgent ? <b>It includes an urgent security fix. Update as soon as you can.</b> : undefined,
          body: (
            <>
              <ul className="k-ny-vers">
                {a.items.map((v) => (
                  <li key={v.version}>
                    <p>
                      <b>{v.version}</b> <small>· {fullDay(v.date)}</small>
                      {v.urgent && <small> · Security fix</small>}
                    </p>
                    <ul>
                      {v.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
              <p className="k-ny-text">
                {a.hosted
                  ? "Updating takes a few minutes in Claude, with the Kanati installer connected and signed in with the email you installed with. Claude backs up the site first and puts the old version back if anything goes wrong. You can go back to this version afterwards too."
                  : "To update, ask Claude in the folder this site was installed from: “Update Kanati LMS”. Claude backs up the database first, and stops with nothing changed if it cannot; if the update then goes wrong, it puts the old version back."}
              </p>
            </>
          ),
          actions: a.hosted ? (
            <a href={UPDATE_IN_CLAUDE} target="_blank" rel="noreferrer" className={main}>
              Update now in Claude
              <span className="sr-only"> (opens Claude in a new tab)</span>
            </a>
          ) : undefined,
          more: { to: "/admin/settings#sec-updates", label: "Version and updates" },
        };
      case "withdrawn":
        return {
          title:
            a.items.length === 1
              ? `Kanati has withdrawn ${a.items[0]?.name ?? "an add-on"}, which this site has`
              : "Kanati has withdrawn add-ons this site has",
          body: (
            <ul className="k-ny-vers" data-withdrawn="">
              {a.items.map((w) => (
                <li key={w.id}>
                  <p>
                    <b>{w.name}</b>{" "}
                    <small>
                      · {w.kind === "skin" ? "a skin" : "an add-on"}, withdrawn {fullDay(w.date)}
                    </small>
                  </p>
                  <p>
                    <small>Why: {w.reason}</small>
                  </p>
                  <p>
                    {w.kind === "skin" ? (
                      w.inUse ? (
                        <>
                          The site uses it now. In <Link to="/admin/add-ons/skins">Skins</Link>, choose
                          another skin and save, then remove it.
                        </>
                      ) : (
                        <>
                          Remove it in <Link to="/admin/add-ons/skins">Skins</Link>.
                        </>
                      )
                    ) : (
                      <>
                        {w.inUse ? (
                          <>
                            It is switched on. Switch it off on{" "}
                            <Link to={`/admin/add-ons/${w.id}`}>its page</Link>, then
                          </>
                        ) : (
                          "It is switched off. To take it off the site,"
                        )}{" "}
                        ask Claude, in the folder this site was installed from, to take it out of the site's
                        add-ons folder with a guided update.
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          ),
          actions: (
            <Link className={main} to="/admin/add-ons">
              Add-ons
            </Link>
          ),
        };
    }
  }

  // A panel an integration adds (decision 62): its detail, whose buttons open each provider's own dashboard in a
  // new tab, with a quiet link to its settings for those who may open them.
  if (item.startsWith("panel:")) {
    const panel = d.integrationPanels.find((p) => `panel:${p.id}` === item);
    if (panel) {
      const providers = panel.sides.map((s) => <ProviderLink key={s.id} side={s} className={other} />);
      return {
        title: panel.title,
        sub: panel.checked
          ? `Checked ${panel.checked.replace(/^Today/, "today").replace(/^Yesterday/, "yesterday")}.`
          : "Not read yet.",
        id: `panel-${panel.id}`,
        body: <PanelDetail panel={panel} />,
        more: panel.href ? { to: panel.href, label: `${panel.hrefName} settings` } : undefined,
        actions: panel.sides.some((s) => providerHref(s)) ? providers : undefined,
      };
    }
  }

  // The figures, each from its tile.
  const o = d.overview;
  const g = d.glance;
  if (item === "fig:active" && g)
    return {
      title: t("Active learners"),
      body: (
        <>
          <p className="k-ny-text">
            <b>{n(g.active.week)}</b> active in the last 7 days · <b>{n(g.active.n)}</b> in the last 30 days ·{" "}
            <b>{n(g.active.of - g.active.n)}</b> not active in 30 days.
          </p>
          <p className="k-ny-note">{t("Active means signed in or spent time on a course.")}</p>
        </>
      ),
      actions: (
        <Link className={main} to="/admin/people">
          Open People
        </Link>
      ),
    };
  if (item === "fig:month" && o && g) {
    const months = o.finished.months;
    const thisMonth = months.at(-1)?.n ?? 0;
    const lastMonth = months.at(-2);
    const before = o.finished.sameDaysLastMonth;
    return {
      title: t("Courses finished"),
      body: (
        <>
          <p className="k-ny-text">
            <b>{n(thisMonth)}</b> finished so far this month
            {before.from ? (
              <>
                , against <b>{n(before.n)}</b> on the same days of {monthName(before.from)}
              </>
            ) : null}
            {lastMonth ? (
              <>
                {" "}
                and <b>{n(lastMonth.n)}</b> in the whole of {monthName(lastMonth.from)}
              </>
            ) : null}
            .
          </p>
          <Completions finished={o.finished} quarter={quarter} />
          <section aria-labelledby="by-course-title" className="k-ny-part">
            <div className="k-ny-parth">
              <h4 id="by-course-title">{t("In the last 30 days, by course")}</h4>
            </div>
            {g.completed.byCourse.length === 0 ? (
              <p className="k-ny-note">{t("No courses completed in the last 30 days.")}</p>
            ) : (
              <Bars
                items={g.completed.byCourse.map((c) => ({ label: c.course, value: c.n, text: n(c.n) }))}
                max={g.completed.byCourse[0]?.n}
              />
            )}
          </section>
        </>
      ),
      actions: (
        <Link className={main} to="/admin/reports?report=overview">
          Open the Overview report
        </Link>
      ),
    };
  }
  if (item === "fig:underway" && o) {
    const underWay = (d.courses ?? [])
      .map((c) => ({ label: c.title, n: c.total - c.done }))
      .filter((c) => c.n > 0)
      .sort((x, y) => y.n - x.n);
    return {
      title: t("Courses under way"),
      body: (
        <>
          <p className="k-ny-text">
            {t(
              `${plural(o.underWay.n, "course place", "course places")} started and not yet finished, across ${plural(o.underWay.courses, "course", "courses")}.`,
            )}
          </p>
          {underWay.length > 0 && (
            <>
              <Bars
                items={underWay.map((c) => ({ label: c.label, value: c.n, text: n(c.n) }))}
                max={underWay[0]?.n}
              />
              <p className="k-ny-note">{t("In the courses with the most learners.")}</p>
            </>
          )}
        </>
      ),
      actions: (
        <Link className={main} to="/admin/reports?report=learners">
          {t("Open the Learners report")}
        </Link>
      ),
    };
  }
  if (item === "fig:exams" && g)
    return {
      title: "First attempts passed, by exam",
      body:
        g.exams.byExam.length === 0 ? (
          <p className="k-ny-text">{t("No exams taken in the last 30 days.")}</p>
        ) : (
          <Bars
            items={g.exams.byExam.map((e) => ({
              label: e.label,
              value: e.percent,
              text: `${e.percent}% of ${e.people}`,
            }))}
          />
        ),
      actions: (
        <Link className={main} to="/admin/reports?report=exams">
          Open the Exam results report
        </Link>
      ),
    };
  if (item === "fig:hours" && g)
    return {
      title: t("Hours spent learning, by course"),
      sub: `${n(g.hours.n)} hours in the last 30 days, ${g.hours.perLearner} h for each active learner.`,
      body:
        g.hours.byCourse.length === 0 ? (
          <p className="k-ny-text">No learning time recorded in the last 30 days.</p>
        ) : (
          <Bars
            items={g.hours.byCourse.map((c) => ({ label: c.course, value: c.hours, text: `${c.hours} h` }))}
            max={g.hours.byCourse[0]?.hours}
          />
        ),
      actions: (
        <Link className={main} to="/admin/reports">
          Open Reports
        </Link>
      ),
    };

  if (item.startsWith("day:")) {
    const day = d.activity?.days.find((x) => !x.future && `day:${x.day}` === item);
    if (day)
      return {
        title: `${weekDay(day.day)}: ${plural(day.n, "person", "people")} active`,
        body:
          day.people.length === 0 ? (
            <p className="k-ny-text">Nobody signed in or learned that day.</p>
          ) : (
            <>
              <Lines
                items={day.people.map((p) => ({
                  key: p.userId,
                  main: <Link to={`/admin/people/${p.userId}`}>{p.name}</Link>,
                }))}
              />
              {day.n > day.people.length && (
                <p className="k-ny-note">and {n(day.n - day.people.length)} more</p>
              )}
            </>
          ),
        actions: (
          <Link className={main} to="/admin/people">
            Open People
          </Link>
        ),
      };
  }
  if (item.startsWith("group:")) {
    const group = d.groups?.find((x) => `group:${x.id}` === item);
    if (group)
      return {
        title: `${group.name}: ${plural(group.overdue, "person", "people")} overdue`,
        sub: `${group.percent}% of its ${plural(group.people, "person", "people")} with due dates are on track.`,
        body: group.items.length > 0 ? <OverdueList items={group.items} /> : undefined,
        actions: (
          <Link className={main} to={`/admin/groups/${group.id}`}>
            {t("Open the group")}
          </Link>
        ),
      };
  }
  if (item.startsWith("topic:")) {
    const topic = d.topics?.find((x) => `topic:${x.examKey}:${x.topic}` === item);
    if (topic)
      return {
        title: `${topic.topic}: ${topic.percent}% of answers correct`,
        body: (
          <p className="k-ny-text">
            {t(
              `In ${topic.exam}, from ${plural(topic.answers, "answer", "answers")} in the last 30 days. A low share can mean the course does not cover the topic well, or a question is unclear.`,
            )}
          </p>
        ),
        actions: (
          <Link
            className={main}
            to={`/admin/reports?report=topics&exam=${encodeURIComponent(topic.examKey)}`}
          >
            Open this exam's results by topic
          </Link>
        ),
      };
  }
  return null;
}

/**
 * An email's words as it reads: a line ending in a colon over a web address is the email's button, so it shows as
 * a link with those words, never as a long raw address.
 */
function MailText({ text }: { text: string }) {
  const paras = text.split(/\n{2,}/);
  return (
    <>
      {paras.map((p, i) => {
        const link = /^https?:\/\/\S+$/.test(p.trim()) ? p.trim() : null;
        const next = paras[i + 1]?.trim() ?? "";
        if (/:$/.test(p.trim()) && /^https?:\/\/\S+$/.test(next)) return null;
        if (link) {
          const words = paras[i - 1]?.trim().endsWith(":")
            ? paras[i - 1]?.trim().slice(0, -1)
            : "Open the link";
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: an email's paragraphs have no identity but their place.
            <p key={i}>
              <a href={link} className="k-ny-mlink">
                {words}
              </a>
            </p>
          );
        }
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: an email's paragraphs have no identity but their place.
          <p key={i} className="whitespace-pre-line">
            {p}
          </p>
        );
      })}
    </>
  );
}

/**
 * "Remind them": the email as it will be sent, and one button to send it. In the panel, Cancel puts back the thing
 * chosen; in the page, where it shows when the form was sent before scripts loaded, Cancel is a link back.
 */
export function RemindCheck({
  confirm,
  cancel,
}: {
  confirm: NonNullable<Result["confirm"]>;
  cancel?: () => void;
}) {
  const f = useFetcher<Result>({ key: ACTIONS_KEY });
  const busy = f.state !== "idle";
  const { count, due } = confirm;
  return (
    <section
      aria-labelledby="remind-h"
      className="k-ny-det k-ny-check"
      id={cancel ? "dash-panel" : undefined}
    >
      <div className="k-ny-dh">
        <h3 id="remind-h">Send this reminder to {plural(count, "person", "people")}?</h3>
        {confirm.note ? <p>{confirm.note}</p> : null}
      </div>
      {confirm.example ? (
        <p className="k-ny-label">
          {count > 1
            ? `This is the email as ${confirm.example} will get it. Each person gets their own, with their name, course, due date and progress.`
            : `This is the email as ${confirm.example} will get it.`}
        </p>
      ) : null}
      <div className="k-ny-mail">
        <p>
          <b>{confirm.subject}</b>
        </p>
        <MailText text={confirm.text} />
      </div>
      <div className="k-ny-acts">
        <f.Form method="post" action={ACTION(confirm.item)} className="contents">
          <input type="hidden" name="intent" value={due ? "remind-due" : "remind"} />
          {due ? (
            <>
              <input type="hidden" name="courseId" value={due.courseId} />
              <input type="hidden" name="day" value={due.day} />
              <input type="hidden" name="who" value={due.who} />
            </>
          ) : (
            confirm.enrolments?.map((id) => <input key={id} type="hidden" name="enrolment" value={id} />)
          )}
          <button type="submit" className={main} disabled={busy}>
            Send {count === 1 ? "the reminder" : `${count} reminders`}
          </button>
        </f.Form>
        {cancel ? (
          <button type="button" className={other} onClick={cancel}>
            Cancel
          </button>
        ) : (
          <Link to={`/admin?item=${encodeURIComponent(confirm.item)}`} className={other}>
            Cancel
          </Link>
        )}
      </div>
      <p className="k-ny-more">
        <Link to={`/admin/notifications/${confirm.kind}`}>Change the wording</Link>
      </p>
    </section>
  );
}

export function NeedsYou({ data }: { data: NeedsData }) {
  const { item } = usePicked();
  const iconOf = useIconFor();
  const rows = useRows(data);
  const f = useFetcher<Result>({ key: ACTIONS_KEY });
  const [dismissed, setDismissed] = useState<Result | null>(null);
  const result = f.data && f.data !== dismissed ? f.data : null;
  // Choosing something else puts away the last answer, and a reminder that was waiting to be sent.
  const answer = useRef(f.data);
  answer.current = f.data;
  // Choosing the row that was already showing (the most urgent one shows by itself) is no new choice: its answer
  // stays, even when it arrives before the choice has finished loading.
  const lastShown = useRef<string | null>(null);
  useEffect(() => {
    if (item !== null && item === lastShown.current) return;
    setDismissed(answer.current ?? null);
  }, [item]);
  const drafts = useRef<Drafts>({ text: {}, sending: null });
  // A reply that was sent leaves its box empty, ready for the next.
  useEffect(() => {
    if (f.state !== "idle" || !f.data) return;
    const sent = drafts.current.sending;
    drafts.current.sending = null;
    // A reply refused keeps its words, to put right and send again.
    if (!sent || !f.data.ok) return;
    delete drafts.current.text[sent];
    // Only the box of the request answered: another request's box keeps its own draft.
    const box = document.getElementById("help-reply");
    if (box instanceof HTMLTextAreaElement && box.dataset.request === sent) box.value = "";
  }, [f.state, f.data]);

  // On a phone the panel is under the page: a reminder's email shown before sending is brought into view, so the
  // page never stops with something half under the top bar.
  const confirming = result?.confirm;
  useEffect(() => {
    if (!confirming || !window.matchMedia("(max-width: 699px)").matches) return;
    document.getElementById("dash-panel")?.scrollIntoView({ block: "start" });
  }, [confirming]);

  // What is shown: the thing chosen, or the first row when nothing is or the thing chosen has gone.
  const first = rows[0]?.item ?? null;
  const drawing: Drawing = { t: useTerms().t, visitors: useVisitorDemo(), f, drafts: drafts.current };
  const asked = detailOf(item, data, drawing);
  const fallback = detailOf(asked ? null : first, data, drawing);
  const detail = asked ?? fallback;
  const shown = asked ? item : first;
  useEffect(() => {
    lastShown.current = shown;
  });

  // One course waiting for review marks its row in the course's own colour; several have no one colour.
  const reviews = data.d.attention.find((a) => a.key === "reviews");
  const [review] = reviews?.key === "reviews" && reviews.items.length === 1 ? reviews.items : [];
  const reviewColour = review ? iconOf(review.icon, review.courseId).from : null;

  // A choice made after the page opened is brought into view (on a phone the panel is under the page) and said
  // to a screen reader. Nothing moves when the page first opens.
  const box = useRef<HTMLElement>(null);
  // The same choice can come to show something else (after a reply, the next request waiting): that is said too,
  // so the line never names what has gone.
  const title = detail?.title ?? "";
  const was = useRef({ shown, title });
  const [said, setSaid] = useState("");
  useEffect(() => {
    const moved = was.current.shown !== shown;
    if (!moved && was.current.title === title) return;
    was.current = { shown, title };
    setSaid(title ? `Showing ${title}` : "");
    if (moved)
      box.current?.scrollIntoView({
        block: window.matchMedia("(max-width: 699px)").matches ? "start" : "nearest",
      });
  }, [shown, title]);

  return (
    <div className="k-ny">
      {rows.length === 0 ? (
        <p className="k-ny-none">No actions right now.</p>
      ) : (
        <ul className="k-ny-list" aria-label="Things that need you, most urgent first">
          {rows.map((r) => (
            <li key={r.item}>
              <PickLink
                item={r.item}
                current={shown === r.item || (r.item === "help" && Boolean(shown?.startsWith("help:")))}
                className="k-ny-row"
                data-pick={r.item}
              >
                <span
                  className="k-ny-mk"
                  data-mark={r.item === "reviews" && reviewColour ? "course" : r.mark}
                  style={
                    r.item === "reviews" && reviewColour
                      ? ({ background: reviewColour, color: "#fff", "--on": reviewColour } as CSSProperties)
                      : undefined
                  }
                  aria-hidden="true"
                >
                  <KIcon name={r.icon} size={16} />
                </span>
                <span className="k-ny-rt" data-attention={r.name}>
                  <b>{r.title}</b>
                  <small>{r.sub}</small>
                </span>
                {r.age && (
                  <span className="k-ny-age">
                    <span aria-hidden="true">{r.age.short}</span>
                    {r.age.long ? <span className="sr-only"> {r.age.long}</span> : null}
                  </span>
                )}
              </PickLink>
            </li>
          ))}
        </ul>
      )}
      <div className="sr-only" aria-live="polite">
        {said}
      </div>
      {result && !result.confirm && (
        <p
          role={result.ok || result.info ? "status" : "alert"}
          className={`k-ny-result ${result.ok || result.info ? "" : "k-ny-bad"}`}
        >
          {result.message}
        </p>
      )}
      {result?.confirm ? (
        <RemindCheck confirm={result.confirm} cancel={() => setDismissed(result)} />
      ) : (
        detail && (
          <section
            ref={box}
            id="dash-panel"
            className="k-ny-det"
            aria-labelledby="needs-detail-h"
            data-item={shown ?? undefined}
          >
            <div id={detail.id} className="contents">
              <div className="k-ny-dh">
                <h3 id="needs-detail-h">{detail.title}</h3>
                {detail.sub ? <p>{detail.sub}</p> : null}
              </div>
              {detail.body}
              {detail.more ? (
                <p className="k-ny-more">
                  <Link to={detail.more.to}>
                    {detail.more.label} <span aria-hidden="true">›</span>
                  </Link>
                </p>
              ) : null}
              {detail.actions ? <div className="k-ny-acts">{detail.actions}</div> : null}
            </div>
          </section>
        )
      )}
    </div>
  );
}
