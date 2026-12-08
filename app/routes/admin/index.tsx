import { screens as addonScreens } from "virtual:kanati-addons/screens";
import { eq, inArray } from "drizzle-orm";
import type { ReactNode } from "react";
import { data, Form, Link, type ShouldRevalidateFunctionArgs, useNavigation } from "react-router";
import { AddonBoundary, AddonProblem } from "~/components/addon-parts";
import { useIconFor } from "~/components/brand-context";
import { CourseIcon } from "~/components/course-art";
import {
  BarsFigure,
  Big,
  GaugeFigure,
  RingFigure,
  SparkFigure,
  StackFigure,
  Tile,
} from "~/components/dash-figures";
import { IntegrationPanelTile } from "~/components/dash-integration";
import { NeedsYou, needsCount, RemindCheck, type Result } from "~/components/dash-needs";
import { PickLink, usePicked } from "~/components/dash-pick";
import { hoursWords, SiteInTime } from "~/components/dash-time";
import { TellKanati } from "~/components/feedback-parts";
import { initials, KIcon, RowMenu } from "~/components/kanati";
import { Term } from "~/components/term";
import { loadSettings } from "~/config/store.server";
import { monthName, periodLabel, todayWords, whenWords } from "~/config/when";
import { courses, enrolments, user as users } from "~/db/schema";
import { rangeOf, weekDay } from "~/lib/dashboard-time";
import type { FrameHandle } from "~/lib/frame";
import { useTerms } from "~/lib/terms";
import { builtAddons } from "~/server/addons/built.server";
import { addonPanels } from "~/server/addons/run.server";
import { requireStaff } from "~/server/admin.server";
import { dashboard } from "~/server/dashboard.server";
import { retryAllFailed } from "~/server/email-log.server";
import { longDate, previewFor, processEmailQueue } from "~/server/email-queue.server";
import { reportRows } from "~/server/feedback.server";
import { setDueDate } from "~/server/learning.server";
import { logError } from "~/server/log";
import { emailLeads, remindOverdue } from "~/server/notifications.server";
import {
  dueChoiceFrom,
  dueReminderCheck,
  leftOutWords,
  remindDue,
  remindedRecently,
} from "~/server/reminders.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/index";

type Loaded = Awaited<ReturnType<typeof loader>>;

/** The page's main action: the first of these the person may use. */
function mainAction(d: Loaded["d"]): { to: string; label: string } | null {
  if (d.shortcuts.people) return { to: "/admin/people?add=1", label: "Add person" };
  if (d.shortcuts.courses) return { to: "/admin/courses?new=1", label: "Create a course" };
  if (d.shortcuts.reports) return { to: "/admin/reports", label: "Run a report" };
  return null;
}

function MainAction({ d }: { d: Loaded["d"] }) {
  const a = mainAction(d);
  return a ? (
    <Link to={a.to} className="k-btn k-btn-pri">
      <KIcon name="plus" size={16} />
      <Term text={a.label} />
    </Link>
  ) : null;
}

// The top bar carries the page's name, today's date and its main action; the right panel is Actions
// (docs/features/dashboard.md), with the count of things to do on its button while it is folded away.
export const handle: FrameHandle<Loaded> = {
  title: "Dashboard",
  guides: ["ADM-STA-EX-01", "ADM-STA-EX-02"],
  frame: {
    title: "heading",
    sub: (l) => l?.today,
    actions: (l) => (l ? <MainAction d={l.d} /> : null),
    panel: (l) =>
      l
        ? {
            label: "Actions",
            count: needsCount(l) || undefined,
            countWords: (n: number) => (n === 1 ? "thing to do" : "things to do"),
            content: <NeedsYou data={l} />,
          }
        : undefined,
  },
};

export function meta() {
  return [{ title: "Dashboard | Administration" }];
}

/** Administration opens here for every staff member (decision 0005; docs/features/dashboard.md). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request);
  const now = new Date();
  const d = await dashboard(services.db, user, {
    siteName: services.siteName,
    now,
    appVersion: services.appVersion,
    statisticsOff: services.statistics?.off ?? false,
    hosted: services.installedWith === "hosted",
    baseURL: services.baseURL,
    integrations: Boolean(services.integrations),
    addons: Boolean(services.addons),
    // The range the time line covers, from the address (Week, Month, Quarter or Year): fetched again when it changes.
    range: rangeOf(new URL(request.url).searchParams.get("range")),
  });
  // Panels that add-ons add (docs/features/add-ons.md, the `dashboard.panel` place), for people who can change
  // settings. With no add-on built in, nothing is asked of the database for them.
  const panels =
    builtAddons().length && user.permissions.includes("settings.manage")
      ? await addonPanels(services.db, await loadSettings(services.db, services.siteName), { id: user.id })
      : [];
  // Tell Kanati (decision 35): the quick report and the person's last three, unless the hosting switched it off.
  const tell =
    services.feedback && !services.feedback.off
      ? {
          email: user.email,
          rows: await reportRows(services, user.id, 3),
          // A pre-release (a beta such as 1.0.0-beta, or a development build, "dev") says it is for beta testers.
          beta: services.appVersion === "dev" || services.appVersion.includes("-"),
        }
      : null;
  return {
    name: user.name,
    panels,
    tell,
    // The moment the page was made: times "ago" are worked out from it, so the page drawn in the browser says the
    // same as the page the server sent (a clock read while drawing gave "1 min ago" on one, "2 min ago" on the
    // other, and React refused the page as sent).
    now: now.toISOString(),
    today: todayWords(now),
    // 0 to 3: the quarter of the year we are in, for the "Year" view of courses finished.
    quarter: Math.floor(
      (Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "numeric" }).format(now)) -
        1) /
        3,
    ),
    // Said in words here, so the page reads the same however it is drawn.
    latest: d.latest?.map((l) => ({ ...l, when: whenWords(new Date(l.at), now) })) ?? null,
    help: d.help
      ? {
          count: d.help.count,
          waited: d.help.oldest ? sinceWords(new Date(d.help.oldest), now) : "",
          items: d.help.items.map((r) => {
            const since = sinceWords(new Date(r.at), now);
            return { ...r, when: since === "a moment" ? "just now" : `${since} ago` };
          }),
        }
      : null,
    d,
  };
}

/**
 * Choosing something on the dashboard changes only what the address says is chosen (`item`, `show`): everything it
 * can show is already on the page, so the figures are not fetched again for that.
 */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.href !== nextUrl.href) {
    const a = new URLSearchParams(currentUrl.search);
    const b = new URLSearchParams(nextUrl.search);
    for (const p of [a, b]) for (const k of ["item", "show"]) p.delete(k);
    if (a.toString() === b.toString()) return false;
  }
  return defaultShouldRevalidate;
}

/** How long since a moment, in words: "a moment", "40 minutes", "12 hours", "3 days". */
function sinceWords(from: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 1) return "a moment";
  if (minutes < 60) return plural(minutes, "minute", "minutes");
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return plural(hours, "hour", "hours");
  return plural(Math.floor(hours / 24), "day", "days");
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const can = (p: (typeof access.permissions)[number]) => access.permissions.includes(p);
  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    return data<Result>(r, { status: r.ok ? 200 : 409 });
  }
  if (intent === "move-due") {
    if (!can("people.manage")) throw data("You cannot change due dates.", { status: 403 });
    const days = Number(form.get("days"));
    if (![7, 14, 30].includes(days)) return data<Result>({ ok: false, message: "Choose 7, 14 or 30 days." });
    const ids = form.getAll("enrolment").map(String).slice(0, 200);
    if (ids.length === 0) return data<Result>({ ok: false, message: "Tick at least one person." });
    const due = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const list = await services.db
      .select({ id: enrolments.id, courseId: enrolments.courseId, name: users.name })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(
        inArray(
          enrolments.id,
          ids.filter((i) => /^[0-9a-f-]{36}$/.test(i)),
        ),
      );
    list.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
    const moved: string[] = [];
    for (const e of list)
      if ((await setDueDate(services.db, actor, e.courseId, e.id, due)).ok) moved.push(e.name);
    // Who, and the date in words, as every other date on the page.
    const who =
      moved.length > 3
        ? `${moved.length} people are`
        : `${moved.length === 1 ? moved[0] : `${moved.slice(0, -1).join(", ")} and ${moved.at(-1)}`} ${
            moved.length === 1 ? "is" : "are"
          }`;
    return data<Result>({
      ok: moved.length > 0,
      message: moved.length
        ? `${who} now due on ${longDate(`${due}T12:00:00Z`)}.`
        : "Nobody's due date could be changed.",
    });
  }
  if (intent === "retry-emails") {
    if (!can("people.manage")) throw data("You cannot send these emails.", { status: 403 });
    const r = await retryAllFailed(services.db, actor);
    await processEmailQueue(services, 10);
    return data<Result>(r);
  }
  const ticked = form
    .getAll("enrolment")
    .map(String)
    .filter((i) => /^[0-9a-f-]{36}$/.test(i))
    .slice(0, 200);
  if (intent === "remind-check") {
    if (!can("people.manage")) throw data("You cannot send reminders.", { status: 403 });
    if (ticked.length === 0) return data<Result>({ ok: false, message: "Tick at least one person." });
    const people = await services.db
      .select({
        id: enrolments.id,
        userId: enrolments.userId,
        courseId: enrolments.courseId,
        dueAt: enrolments.dueAt,
        email: users.email,
        name: users.name,
        course: courses.title,
      })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .innerJoin(courses, eq(courses.id, enrolments.courseId))
      .where(inArray(enrolments.id, ticked));
    // In the order of the list they were ticked in, so the example is the first person shown there.
    people.sort((x, y) => ticked.indexOf(x.id) - ticked.indexOf(y.id));
    if (people.length === 0)
      return data<Result>({ ok: false, message: "None of those people can be reminded now." });
    // The same rule as a deadline's reminder: anyone reminded about the course in the last day is left out, and
    // the panel says who.
    const recent = await remindedRecently(
      services.db,
      people.map((x) => x.id),
    );
    const fresh = people.filter((x) => !recent.has(x.id));
    const note = leftOutWords(people.filter((x) => recent.has(x.id)).map((x) => x.name));
    const [p] = fresh;
    if (!p) return data<Result>({ ok: false, message: `Nobody was reminded. ${note}` });
    // The email as the first of them will get it; each gets their own.
    const mail = await previewFor(services, {
      kind: "overdue",
      userId: p.userId,
      toEmail: p.email,
      name: p.name,
      data: { enrolmentId: p.id, courseId: p.courseId, course: p.course, dueAt: p.dueAt, by: "hand" },
    });
    return data<Result>({
      ok: true,
      message: "",
      confirm: {
        kind: "overdue",
        item: "overdue",
        count: fresh.length,
        enrolments: fresh.map((x) => x.id),
        note: note || undefined,
        example: p.name,
        ...mail,
      },
    });
  }
  // Reminding the people due on a deadline (docs/features/dashboard.md, "Reminding people before a deadline"): the
  // email and who it reaches first, then sent.
  if (intent === "remind-due-check" || intent === "remind-due") {
    if (!can("people.manage")) throw data("You cannot send reminders.", { status: 403 });
    const choice = dueChoiceFrom(form);
    if (!choice)
      return data<Result>({ ok: false, message: "That deadline is not recognised." }, { status: 400 });
    if (intent === "remind-due") {
      const r = await remindDue(services.db, actor, choice, services.siteName);
      if (r.ok) await processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
      return data<Result>({ ok: r.ok, message: r.message });
    }
    const r = await dueReminderCheck(services.db, choice, services.siteName);
    if (!r.ok) return data<Result>({ ok: false, message: r.message });
    // The email as the first of them will get it, with their name, course, due date and progress; each gets their
    // own.
    const { first } = r;
    const mail = await previewFor(services, {
      kind: "dueSoon",
      userId: first.userId,
      toEmail: first.email,
      name: first.name,
      data: first.data,
    });
    return data<Result>({
      ok: true,
      message: "",
      confirm: {
        kind: "dueSoon",
        item: `due:${choice.courseId}:${choice.day}`,
        count: r.count,
        note: r.note,
        due: choice,
        example: first.name,
        ...mail,
      },
    });
  }
  if (intent === "remind") {
    if (!can("people.manage")) throw data("You cannot send reminders.", { status: 403 });
    const r = await remindOverdue(services.db, actor, ticked);
    if (r.ok) await processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
    return data<Result>({ ok: r.ok, message: r.message });
  }
  if (intent === "leads") {
    if (!can("people.manage")) throw data("You cannot email group leads.", { status: 403 });
    if (ticked.length === 0) return data<Result>({ ok: false, message: "Tick at least one person." });
    const people = await services.db
      .select({ userId: enrolments.userId })
      .from(enrolments)
      .where(inArray(enrolments.id, ticked));
    const r = await emailLeads(
      services.db,
      actor,
      people.map((p) => p.userId),
    );
    if (r.ok) await processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
    return data<Result>({ ok: r.ok, message: r.message, info: "info" in r ? r.info : undefined });
  }
  return data<Result>({ ok: false, message: "That action is not recognised." }, { status: 400 });
}

// ---- Words ----

const TZ = "Europe/London";
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ });
const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const n = (v: number) => v.toLocaleString("en-GB");

/** A figure against the one before it, in plain words: "3 more than the 30 days before". */
function against(now: number, before: number, than: string): string {
  if (now === before) return `the same as ${than}`;
  const by = Math.abs(now - before);
  return `${n(by)} ${now > before ? "more" : "fewer"} than ${than}`;
}

// ---- The page ----

type D = Route.ComponentProps["loaderData"]["d"];

/**
 * The main pane (docs/features/dashboard.md): the site in time, the tiles of key figures, then the lists that are
 * there to read. What needs the person is in the right panel, which also shows whatever is chosen here.
 */
export default function Dashboard({ loaderData, actionData }: Route.ComponentProps) {
  const { d, today, latest, panels, tell, now } = loaderData;
  const { shown } = usePicked();
  // An action sent before scripts load answers here; one sent from the panel answers in the panel.
  const result = actionData as Result | undefined;
  const action = mainAction(d);
  const figures = d.overview && d.glance && d.activity ? { o: d.overview, g: d.glance, a: d.activity } : null;
  const more = Boolean(d.courses || d.track || d.groups || latest || d.changes || (d.topics && !figures));
  const nothing = !d.time && !figures && !more && panels.length === 0 && d.integrationPanels.length === 0;
  return (
    <div className="k-page k-dash">
      {/* Phones have no top bar: the page's name, the date and its main action are here instead. */}
      <div className="k-phead">
        <h1>Dashboard</h1>
        <p className="k-lead">{today}</p>
        {action && (
          <div className="k-pacts">
            <MainAction d={d} />
          </div>
        )}
      </div>

      {result && <ActionAnswer result={result} />}

      {d.time && <SiteInTime time={d.time} shown={shown} />}

      {figures && (
        <section className="k-dgrid" aria-labelledby="figures-h">
          <h2 id="figures-h" className="sr-only">
            Key figures
          </h2>
          <ActiveTile g={figures.g} />
          <FinishedTile o={figures.o} />
          <UnderWayTile o={figures.o} courses={d.courses} />
          <ExamTile g={figures.g} topics={d.topics} />
          <TimeTile g={figures.g} hours={d.time?.hours30 ?? []} />
          <ActivityTile a={figures.a} />
        </section>
      )}

      {/* Panels the Integrations package's parts add (decision 62), drawn from their data by the core. */}
      {d.integrationPanels.length > 0 && (
        <section className="k-dgrid" aria-labelledby="int-panels-h" data-integration-panels="">
          <h2 id="int-panels-h" className="sr-only">
            From integrations
          </h2>
          {d.integrationPanels.map((p) => (
            <IntegrationPanelTile key={p.id} panel={p} />
          ))}
        </section>
      )}

      {more && (
        <section className="k-dgrid" aria-labelledby="more-h">
          <h2 id="more-h" className="sr-only">
            <Term text="Courses, groups and recent activity" />
          </h2>
          {d.courses && (
            <CoursesTile courses={d.courses} total={d.overview?.courses} canOpen={d.shortcuts.courses} />
          )}
          {d.track && <TrackTile track={d.track} />}
          {d.groups && <GroupsTile groups={d.groups} />}
          {d.topics && !figures && <TopicsTile topics={d.topics} />}
          {latest && <LatestTile latest={latest} />}
          {d.changes && <ChangesTile changes={d.changes} now={now} />}
        </section>
      )}

      {panels.length > 0 && (
        <section className="k-dgrid" aria-labelledby="addons-h" data-addon-panels="">
          <div className="k-dsech">
            <h2 id="addons-h">From add-ons</h2>
            <p>
              Panels added by the add-ons switched on in <Link to="/admin/add-ons">Add-ons</Link>.
            </p>
          </div>
          {panels.map((p) => {
            const own = addonScreens[p.id];
            const Panel = p.key
              ? own?.DashboardPanels && Object.hasOwn(own.DashboardPanels, p.key)
                ? own.DashboardPanels[p.key]
                : undefined
              : own?.DashboardPanel;
            const headingId = `addon-panel-${p.id.replace("/", "-")}${p.key ? `-${p.key}` : ""}`;
            return (
              <section
                key={headingId}
                aria-labelledby={headingId}
                className="k-dtile"
                data-addon-panel={p.key ? `${p.id}:${p.key}` : p.id}
              >
                <h3 id={headingId} className="k-dth">
                  <KIcon name="addon" size={16} />
                  <span>{p.label}</span>
                </h3>
                <p className="k-dcap">From {p.name}</p>
                <div className="k-daddon">
                  {p.problem ? (
                    <AddonProblem message={p.problem} />
                  ) : Panel ? (
                    <AddonBoundary name={p.name}>
                      <Panel data={p.data} />
                    </AddonBoundary>
                  ) : (
                    <AddonProblem message={`${p.name} has no screen for this panel.`} />
                  )}
                </div>
              </section>
            );
          })}
        </section>
      )}

      {nothing && (
        <p className="k-dnone" data-nothing="">
          There are no figures here for your user type. Your actions are listed under Actions.
        </p>
      )}

      {/* Tell Kanati (decision 35): closed, one line, so it costs little room. */}
      {tell && <TellKanati rows={tell.rows} email={tell.email} beta={tell.beta} />}
    </div>
  );
}

/**
 * What an action answered when it was sent as a whole page: Undo, or one of the panel's forms sent before scripts
 * loaded. With scripts, the panel's forms answer in the panel.
 */
function ActionAnswer({ result }: { result: Result }) {
  if (result.confirm)
    return (
      <div className="k-dtile k-ny">
        <RemindCheck confirm={result.confirm} />
      </div>
    );
  return (
    <p role={result.ok ? "status" : "alert"} className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}>
      {result.message}
    </p>
  );
}

// ---- The tiles of key figures ----

function ActiveTile({ g }: { g: NonNullable<D["glance"]> }) {
  const { t } = useTerms();
  const { active } = g;
  return (
    <Tile id="tile-active" icon="people" label={t("Active learners")} item="fig:active">
      <div className="k-dtb">
        <RingFigure
          percent={active.of ? (active.n / active.of) * 100 : 0}
          label={`${n(active.n)} of ${n(active.of)} people active`}
        />
        <div className="k-dcol">
          <Big small={`of ${n(active.of)}`}>{n(active.n)}</Big>
          <p className="k-dcap">in the last 30 days</p>
          <p className="k-dcap">{against(active.n, active.before, "the 30 days before")}</p>
        </div>
      </div>
    </Tile>
  );
}

function FinishedTile({ o }: { o: NonNullable<D["overview"]> }) {
  const { t } = useTerms();
  const weeks = o.finished.weeks;
  const thisMonth = o.finished.months.at(-1)?.n ?? 0;
  // Compared with the same days of last month, not the whole of it, so early in a month it shows no false fall.
  const before = o.finished.sameDaysLastMonth;
  return (
    <Tile id="tile-finished" icon="check" label={t("Courses finished")} item="fig:month">
      <div className="k-dtb">
        <div className="k-dcol">
          <Big small="this month">{n(thisMonth)}</Big>
          {before.from && (
            <p className="k-dcap">
              {n(before.n)} by the same day of {monthName(before.from)}
            </p>
          )}
        </div>
        <BarsFigure
          values={weeks.map((w) => w.n)}
          label={`Finished each week for ${weeks.length} weeks: ${weeks
            .map((w) => `${periodLabel(w.from, "weeks")} ${w.n}`)
            .join(", ")}`}
        />
      </div>
    </Tile>
  );
}

function UnderWayTile({ o, courses }: { o: NonNullable<D["overview"]>; courses: D["courses"] }) {
  const { t } = useTerms();
  const iconOf = useIconFor();
  const parts = (courses ?? [])
    .map((c) => ({ key: c.id, name: c.title, value: c.total - c.done, colour: iconOf(c.icon, c.id).from }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 4);
  const rest = o.underWay.n - parts.reduce((sum, p) => sum + p.value, 0);
  if (rest > 0) parts.push({ key: "rest", name: t("Other courses"), value: rest, colour: "var(--ink2)" });
  return (
    <Tile id="tile-underway" icon="courses" label={t("Courses under way")} item="fig:underway">
      <Big small="enrolled, not finished">{n(o.underWay.n)}</Big>
      {parts.length === 0 ? (
        <p className="k-dcap">
          <Term text="Nobody has a course under way." />
        </p>
      ) : (
        <StackFigure
          parts={parts}
          label={t(`By course: ${parts.map((p) => `${p.name} ${p.value}`).join(", ")}`)}
        />
      )}
    </Tile>
  );
}

const topicItem = (topic: { examKey: string; topic: string }) => `topic:${topic.examKey}:${topic.topic}`;

function ExamTile({ g, topics }: { g: NonNullable<D["glance"]>; topics: D["topics"] }) {
  const { exams } = g;
  return (
    <Tile id="tile-exams" icon="record" label="Exams passed first time" item="fig:exams">
      <div className="k-dtb">
        <GaugeFigure
          percent={exams.percent}
          label={
            exams.percent === null
              ? "No exams taken in the last 30 days"
              : `${exams.percent}% of ${n(exams.n)} first attempts passed in the last 30 days`
          }
        >
          {exams.percent === null ? "–" : `${exams.percent}%`}
        </GaugeFigure>
        <div className="k-dcol">
          {exams.percent === null ? (
            <p className="k-dcap">
              <Term text="No exams taken in the last 30 days." />
            </p>
          ) : topics && topics.length > 0 ? (
            <ul className="k-dkv" aria-label="The topics people get wrong most, by share of answers correct">
              {topics.map((topic) => (
                <li key={topicItem(topic)}>
                  <PickLink item={topicItem(topic)} reveal data-pick={topicItem(topic)}>
                    <span>{topic.topic}</span>
                    <b>{topic.percent}%</b>
                  </PickLink>
                </li>
              ))}
            </ul>
          ) : (
            <p className="k-dcap">
              of {plural(exams.n, "first attempt", "first attempts")} in the last 30 days
            </p>
          )}
        </div>
      </div>
    </Tile>
  );
}

function TimeTile({ g, hours }: { g: NonNullable<D["glance"]>; hours: number[] }) {
  const { t } = useTerms();
  return (
    <Tile id="tile-time" icon="clock" label="Time spent learning" item="fig:hours">
      <Big small="in the last 30 days">{hoursWords(g.hours.n)}</Big>
      <p className="k-dcap">{t(`${g.hours.perLearner} h for each active learner`)}</p>
      <SparkFigure values={hours} />
    </Tile>
  );
}

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/** The busiest day of the week in the weeks shown, in a sentence. */
function busiest(days: NonNullable<D["activity"]>["days"]): string {
  const past = days.filter((d) => !d.future);
  if (past.every((d) => d.n === 0)) return "Nobody has been active in these five weeks.";
  const names = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
  const totals = new Map<number, number>();
  for (const d of past) {
    const w = new Date(`${d.day}T12:00:00Z`).getUTCDay();
    totals.set(w, (totals.get(w) ?? 0) + d.n);
  }
  const best = [...totals].sort((a, b) => b[1] - a[1])[0];
  return best ? `Busiest on ${names[best[0]]}.` : "";
}

function ActivityTile({ a }: { a: NonNullable<D["activity"]> }) {
  const max = Math.max(1, ...a.days.map((d) => d.n));
  const level = (v: number) => (v === 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  return (
    <Tile id="tile-activity" icon="catalogue" label="Active by day, five weeks">
      <Big small="signed in now">{n(a.signedInNow)}</Big>
      <p className="k-dcap">{busiest(a.days)}</p>
      <div className="k-dheat">
        <div className="k-dheat-h" aria-hidden="true">
          {DAY_LETTERS.map((letter, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the days of the week
            <span key={i}>{letter}</span>
          ))}
        </div>
        <ul aria-label="People active each day for five weeks">
          {a.days.map((day) => (
            <li key={day.day}>
              {day.future ? (
                <span className="k-dheat-f" aria-hidden="true" />
              ) : (
                <PickLink
                  item={`day:${day.day}`}
                  reveal
                  className="k-dheat-c"
                  aria-label={`${weekDay(day.day)}: ${plural(day.n, "person", "people")} active`}
                  data-pick={`day:${day.day}`}
                >
                  <span data-level={level(day.n)} data-today={day.today ? "" : undefined}>
                    {day.n}
                  </span>
                </PickLink>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Tile>
  );
}

// ---- The lists under the tiles ----

/** A tile that holds a list: its name, a way to the whole list, then the rows. */
function ListTile({
  id,
  icon,
  label,
  all,
  wide = false,
  children,
}: {
  id: string;
  icon: Parameters<typeof KIcon>[0]["name"];
  label: string;
  all?: { to: string; label: ReactNode; name: string };
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`k-dtile k-dlt ${wide ? "k-dwide" : ""}`} aria-labelledby={id}>
      <div className="k-dlth">
        <h3 id={id} className="k-dth">
          <KIcon name={icon} size={16} />
          <span>{label}</span>
        </h3>
        {all && (
          <Link to={all.to} className="k-dall">
            {all.label}
            <span className="sr-only"> {all.name}</span>
            <span aria-hidden="true"> ›</span>
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** The published courses with the most learners, and how far through them people are. */
function CoursesTile({
  courses,
  total,
  canOpen,
}: {
  courses: NonNullable<D["courses"]>;
  total?: number;
  canOpen: boolean;
}) {
  const { t } = useTerms();
  return (
    <ListTile
      id="courses-h"
      icon="courses"
      label={t("Courses")}
      wide
      all={
        canOpen
          ? { to: "/admin/courses", label: total ? `All ${n(total)}` : "All", name: t("courses") }
          : undefined
      }
    >
      {courses.length === 0 ? (
        <p className="k-dcap">
          <Term text={"Nobody is enrolled on a published course yet."} />
        </p>
      ) : (
        <ul className="k-drows">
          {courses.map((c) => (
            <li key={c.id}>
              <CourseIcon icon={c.icon} courseId={c.id} size={28} />
              <span className="k-dr1">
                <Link to={`/admin/courses/${c.id}/learners`}>{c.title}</Link>
                <small>
                  <Term text={plural(c.total, "learner", "learners")} />
                  {c.overdue > 0 ? <span className="k-dbad"> · {n(c.overdue)} overdue</span> : null}
                </small>
              </span>
              <span
                className="k-dprog"
                role="img"
                aria-label={`${c.percent}% have finished: ${c.done} of ${c.total}${c.overdue > 0 ? `, ${c.overdue} overdue` : ""}`}
              >
                <i style={{ width: `${c.percent}%` }} />
              </span>
              <span className="k-dpc" aria-hidden="true">
                {c.percent}%
              </span>
              {canOpen && (
                <RowMenu
                  name={c.title}
                  actions={[
                    { kind: "link", label: "Open the course", to: `/admin/courses/${c.id}` },
                    { kind: "link", label: "See learners", to: `/admin/courses/${c.id}/learners` },
                    { kind: "link", label: "Preview", to: `/admin/courses/${c.id}/preview` },
                  ]}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </ListTile>
  );
}

/** People with due dates, each counted once by where they stand, as one bar split four ways. */
function TrackTile({ track }: { track: NonNullable<D["track"]> }) {
  const total = track.onTrack + track.finished + track.soon + track.overdue;
  const share = total ? Math.round(((total - track.overdue) / total) * 100) : 0;
  const parts = [
    { key: "finished", name: "Finished", value: track.finished, colour: "var(--ink)" },
    { key: "on-track", name: "On track", value: track.onTrack, colour: "var(--ink2)" },
    { key: "soon", name: "Due within a week", value: track.soon, colour: "var(--k-dquiet)" },
    { key: "overdue", name: "Overdue", value: track.overdue, colour: "var(--bad)" },
  ];
  return (
    <ListTile
      id="track-h"
      icon="flag"
      label="Who is on track"
      all={{
        to: "/admin/reports?report=learners&status=Overdue",
        label: "Report",
        name: "of learners overdue",
      }}
    >
      {total === 0 ? (
        <p className="k-dcap">
          <Term text={"No courses have due dates yet."} />
        </p>
      ) : (
        <>
          <Big small="not overdue">{share}%</Big>
          <p className="k-dcap">of {plural(total, "person", "people")} with due dates</p>
          <StackFigure
            parts={parts}
            label={`Of ${plural(total, "person", "people")} with due dates: ${parts
              .map((p) => `${p.name} ${p.value}`)
              .join(", ")}`}
          />
        </>
      )}
    </ListTile>
  );
}

function GroupsTile({ groups }: { groups: NonNullable<D["groups"]> }) {
  const { t } = useTerms();
  const [worst] = groups;
  return (
    <ListTile
      id="groups-h"
      icon="people"
      label={t("Groups furthest behind")}
      all={{ to: "/admin/groups", label: "All", name: t("groups") }}
    >
      {groups.length === 0 || !worst ? (
        <p className="k-dcap">
          <Term text={"No group has people with due dates yet."} />
        </p>
      ) : (
        <>
          <ul className="k-dpicks" aria-label={t("Share of each group on track")}>
            {groups.map((g) => (
              <li key={g.id}>
                <PickLink item={`group:${g.id}`} reveal data-pick={`group:${g.id}`}>
                  <span>{g.name}</span>
                  <b>
                    {g.percent}%<span className="sr-only"> on track</span>
                  </b>
                  <i aria-hidden="true">
                    <i style={{ width: `${g.percent}%` }} />
                  </i>
                </PickLink>
              </li>
            ))}
          </ul>
          <p className="k-dcap">
            {worst.name} is furthest behind
            {worst.overdue > 0 ? `, with ${plural(worst.overdue, "person", "people")} overdue` : ""}.
          </p>
        </>
      )}
    </ListTile>
  );
}

/** The exam topics with the lowest share of answers correct, for people who see no exam figure above. */
function TopicsTile({ topics }: { topics: NonNullable<D["topics"]> }) {
  return (
    <ListTile id="topics-h" icon="record" label="Topics people get wrong">
      {topics.length === 0 ? (
        <p className="k-dcap">
          <Term text={"Not enough exam answers in the last 30 days yet."} />
        </p>
      ) : (
        <>
          <ul className="k-dpicks" aria-label="Share of answers correct">
            {topics.map((topic) => (
              <li key={topicItem(topic)}>
                <PickLink item={topicItem(topic)} reveal data-pick={topicItem(topic)}>
                  <span>{topic.topic}</span>
                  <b>{topic.percent}%</b>
                  <i aria-hidden="true">
                    <i style={{ width: `${topic.percent}%` }} />
                  </i>
                </PickLink>
              </li>
            ))}
          </ul>
          <p className="k-dcap">Share of answers correct, last 30 days; lowest first.</p>
        </>
      )}
    </ListTile>
  );
}

/** The latest things learners did. */
function LatestTile({ latest }: { latest: NonNullable<Loaded["latest"]> }) {
  return (
    <ListTile id="latest-h" icon="bell" label="Latest">
      {latest.length === 0 ? (
        <p className="k-dcap">Nothing yet: courses started and finished show here.</p>
      ) : (
        <ul className="k-drows">
          {latest.map((l) => (
            <li key={`${l.userId}-${l.kind}-${l.at}`}>
              <span aria-hidden="true" className="k-avt k-avt-n">
                {initials(l.name)}
              </span>
              <span className="k-dr1">
                <span>
                  <Link to={`/admin/people/${l.userId}`}>{l.name}</Link> {l.kind} {l.course}
                </span>
                <small>{l.when}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </ListTile>
  );
}

function ChangesTile({ changes, now }: { changes: NonNullable<D["changes"]>; now: string }) {
  const busy = useNavigation().state !== "idle";
  const ago = (iso: string) => {
    const mins = Math.round((Date.parse(now) - new Date(iso).getTime()) / 60_000);
    if (mins < 60) return mins <= 1 ? "just now" : `${mins} min ago`;
    if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
    return shortDate(iso);
  };
  return (
    <ListTile
      id="changes-h"
      icon="audit"
      label="Recent changes"
      all={{ to: "/admin/history", label: "All", name: "recent changes" }}
    >
      {changes.length === 0 ? (
        <p className="k-dcap">No changes yet.</p>
      ) : (
        <ol className="k-drows">
          {changes.map((c) => (
            <li key={c.id}>
              <span className="k-dr1">
                <span>
                  <b>{c.what}</b>
                  {c.undo ? " put back" : " changed"} by {c.by}
                </span>
                <small>{ago(c.at)}</small>
              </span>
              {!c.undo && (
                <Form method="post">
                  <input type="hidden" name="intent" value="undo" />
                  <input type="hidden" name="changeId" value={c.id} />
                  <button type="submit" disabled={busy} aria-label={`Undo: ${c.what}`} className="k-dundo">
                    Undo
                  </button>
                </Form>
              )}
            </li>
          ))}
        </ol>
      )}
    </ListTile>
  );
}
