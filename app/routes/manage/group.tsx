import { and, eq, inArray } from "drizzle-orm";
import { useEffect } from "react";
import { data, Form, Link, useFetcher, useLocation, useNavigation } from "react-router";
import { EmptyState } from "~/components/empty-state";
import { FigureStrip } from "~/components/figure-strip";
import { input } from "~/components/forms";
import { Avatar, KIcon, Tag } from "~/components/kanati";
import {
  type ListColumn,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  SelectTable,
  useOpenWhenChosen,
  useSelection,
} from "~/components/list-parts";
import { Popup, PopupActions, UndoNote, usePopupClose, useRefusalInPopup } from "~/components/popup";
import { Term } from "~/components/term";
import { groupMembers } from "~/db/schema";
import type { FrameHandle, FramePanel } from "~/lib/frame";
import { oneChosen, selectionOf, selectionRevalidate, withoutSelection } from "~/lib/list-selection";
import {
  addGroupPeople,
  checkGroupPeople,
  groupCourseChoices,
  groupFigures,
  groupPeople,
  inGroup,
  managerEnrol,
  putBackInGroup,
  removeFromGroup,
  requireGroupManager,
} from "~/server/group-managers.server";
import { peopleSort, personGlance, sendWelcome } from "~/server/people-admin.server";
import { getPerson, sendSignInLink } from "~/server/person.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/group";

type Loaded = Awaited<ReturnType<typeof loader>>;

const subLine = (l: Loaded) =>
  [l.group.ref ? `Ref No ${l.group.ref}` : "", `${plural(l.figures.people, "person", "people")}`]
    .filter(Boolean)
    .join(" · ");

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** The key of the form that adds one person: the box in the top bar sends it, the page says what happened. */
const ADD = "lead-add-person";

/** Closes the Add person box once the person is added; a refusal stays inside it. */
function ClosesWhenAdded() {
  const close = usePopupClose();
  const f = useFetcher<{ message: string; error: boolean }>({ key: ADD });
  useEffect(() => {
    if (f.state === "idle" && f.data && !f.data.error) close();
  }, [f.state, f.data, close]);
  return null;
}

/**
 * Add person: the page's one main button, in the top bar (and under the heading on a phone). It opens a box with
 * the person's name and email address; they join the group as a learner.
 */
function AddPerson({ l }: { l: Loaded }) {
  const f = useFetcher<{ message: string; error: boolean }>({ key: ADD });
  const busy = f.state !== "idle";
  return (
    <>
      <Popup
        label={
          <>
            <KIcon name="plus" size={16} />
            Add person
          </>
        }
        openerClassName="k-btn k-btn-pri"
        openerAttrs={{ "data-tour": "team-add" }}
        title={`Add a person to ${l.group.name}`}
      >
        <ClosesWhenAdded />
        {f.state === "idle" && f.data?.error && (
          <p role="alert" className="k-note k-note-bad mb-3">
            {f.data.message}
          </p>
        )}
        <f.Form method="post" action={`/manage/${l.group.id}`} className="space-y-3">
          <input type="hidden" name="intent" value="add-person" />
          <div className="space-y-1">
            <label htmlFor="add-name" className="k-label">
              Name
            </label>
            <input id="add-name" name="name" required className={input} />
          </div>
          <div className="space-y-1">
            <label htmlFor="add-email" className="k-label">
              Email address
            </label>
            <input id="add-email" name="email" type="email" required className={input} />
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Add to {l.group.name}
            </button>
          </PopupActions>
        </f.Form>
      </Popup>
      <Link to={`/manage/${l.group.id}/add`} className="k-btn k-btn-alt">
        Add several people
      </Link>
    </>
  );
}

/** The panel is there only while someone is chosen or ticked: with nobody chosen the list has the whole width. */
function groupPanel(l: Loaded, search: URLSearchParams): FramePanel | undefined {
  const sel = selectionOf(
    search,
    l.people.rows.map((r) => r.id),
    l.people.total,
  );
  const person = sel.ids.length <= 1 ? l.chosen : null;
  const count = person ? 1 : sel.count;
  if (!count) return undefined;
  return {
    label: count > 1 ? "People selected" : "Person",
    count: count || undefined,
    content: <GroupPanel l={l} />,
    // On a phone a person comes up as a sheet; closing it lets go of them. Ticked rows wait for "Actions".
    sheet: {
      state: person ? "open" : count ? "ready" : "none",
      closeTo: `/manage/${l.group.id}${person ? withoutSelection(search.toString()) : `?${search}`}`,
    },
  };
}

// The top bar names the group, with its Ref No and how many people are in it, and the page's main button. The
// right panel shows the person or people chosen in the list.
export const handle: FrameHandle<Loaded> = {
  title: "Your group",
  frame: {
    title: "heading",
    name: (l) => l?.group.name,
    sub: (l) => (l ? subLine(l) : null),
    actions: (l) => (l ? <AddPerson l={l} /> : null),
    panel: (l, at) => (l ? groupPanel(l, at.search) : undefined),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.group.name ?? "Your group"} | Your group` }];
}

/** Ticking rows changes only the address's `sel`: the list is fetched again only for the one person shown. */
export const shouldRevalidate = selectionRevalidate;

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { group, me } = await requireGroupManager(services, request, params.groupId);
  const url = new URL(request.url);
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const q = await searchWords(services.secret, me.sessionId ?? "", request);
  const sort = peopleSort(url.searchParams.get("sort"));
  const now = new Date();
  const one = oneChosen(url.searchParams);
  const [people, figures, published, chosen] = await Promise.all([
    groupPeople(services.db, group.id, q, Number(url.searchParams.get("page") ?? 1), now, sort),
    groupFigures(services.db, group.id),
    // Archived courses are not offered; each person's own access is checked when they are enrolled.
    groupCourseChoices(services.db),
    // The one person chosen, for the panel: only someone in this group.
    one && (await inGroup(services.db, one, group.id)) ? personGlance(services.db, [], one, now) : null,
  ]);
  return { group, people, figures, published, q, sort, chosen };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { me, actor, group } = await requireGroupManager(services, request, params.groupId);
  const db = services.db;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const userId = String(form.get("userId") ?? "");
  const done = (r: { ok: boolean; message: string }) => ({ message: r.message, error: !r.ok });
  // The people the form names who are in this group, in the order given: one from a row, or several ticked.
  const members = async () => {
    const ids = [...new Set(form.getAll("userId").map(String))].filter(Boolean);
    if (ids.length === 0) return [];
    const inside = new Set(
      (
        await db
          .select({ id: groupMembers.userId })
          .from(groupMembers)
          .where(and(eq(groupMembers.groupId, group.id), inArray(groupMembers.userId, ids)))
      ).map((r) => r.id),
    );
    const out = [];
    for (const id of ids) {
      if (!inside.has(id)) continue;
      const p = await getPerson(db, id, []);
      if (p) out.push(p);
    }
    return out;
  };
  switch (intent) {
    case "add-person": {
      const row = { name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
      const [check] = await checkGroupPeople(db, [row]);
      if (check?.status === "problem") return done({ ok: false, message: check.detail });
      return done(await addGroupPeople(db, actor, group.id, [row]));
    }
    case "welcome": {
      const people = await members();
      if (people.length === 0) return done({ ok: false, message: "That person is not in your group." });
      const r = await sendWelcome(
        db,
        actor,
        people.map((p) => p.id),
        true,
      );
      if (people.length === 1) {
        const p = people[0] as (typeof people)[number];
        return done(
          r.count
            ? { ok: true, message: `The welcome email is on its way to ${p.email}.` }
            : { ok: false, message: `${p.name} is deactivated, so no email was sent.` },
        );
      }
      return done(
        r.count
          ? {
              ok: true,
              message: `The welcome email is on its way to ${plural(r.count, "person", "people")}.`,
            }
          : { ok: false, message: "Everyone chosen is deactivated, so no email was sent." },
      );
    }
    case "link": {
      const people = await members();
      if (people.length === 0) return done({ ok: false, message: "That person is not in your group." });
      if (people.length === 1)
        return done(await sendSignInLink(services, request, actor, people[0] as (typeof people)[number]));
      let sent = 0;
      const refused: string[] = [];
      for (const p of people) {
        const r = await sendSignInLink(services, request, actor, p);
        if (r.ok) sent++;
        else refused.push(`${p.name}: ${r.message}`);
      }
      return done({
        ok: sent > 0,
        message: [
          sent ? `A sign-in link has been sent to ${plural(sent, "person", "people")}.` : "",
          refused.length ? `Not sent to ${refused.join(" ")}` : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
    }
    case "remove": {
      // Done straight away; the page then says so with Undo, which puts them back (decision 61).
      const r = await removeFromGroup(db, actor, group.id, userId);
      if (!r.ok) return done(r);
      const p = await getPerson(db, userId, []);
      return {
        ...done(r),
        removed: { changeId: r.changeId, name: p?.name ?? "They" },
      };
    }
    case "put-back": {
      const r = await putBackInGroup(db, actor, group.id, String(form.get("changeId") ?? ""));
      if (!r.ok) return done(r);
      const p = await getPerson(db, r.userId, []);
      return done({
        ok: true,
        message: `Undone: ${p?.name ?? "they"} ${p ? "is" : "are"} back in ${group.name}.`,
      });
    }
    case "enrol": {
      const everyone = form.get("who") === "everyone";
      const ticked = form.getAll("userId").map(String);
      if (!everyone && ticked.length === 0)
        return done({ ok: false, message: "Tick the people to enrol, or choose everyone in the group." });
      const rows = await db
        .select({ id: groupMembers.userId })
        .from(groupMembers)
        .where(
          and(
            eq(groupMembers.groupId, group.id),
            everyone ? undefined : inArray(groupMembers.userId, ticked),
          ),
        );
      if (rows.length === 0) return done({ ok: false, message: "Nobody in your group was chosen." });
      // Not themselves, and only on courses open to each person (security review M10).
      return done(
        await managerEnrol(
          db,
          actor,
          me,
          String(form.get("courseId") ?? ""),
          rows.map((r) => r.id),
        ),
      );
    }
    default:
      throw data("That action is not recognised.", { status: 400 });
  }
}

const welcomeText = {
  none: "Not sent",
  sending: "Sending",
  invited: "Sent",
  "signed-in": "Signed in",
  deactivated: "Deactivated",
} as const;
const tone = {
  none: "warn",
  sending: "accent",
  invited: "accent",
  "signed-in": "ok",
  deactivated: "plain",
} as const;
const day = (iso: string | null) => {
  if (!iso) return "Never";
  const d = new Date(iso);
  const fmt = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
  return fmt(d) === fmt(new Date())
    ? "Today"
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      });
};
const shortDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      })
    : "";

type Row = Loaded["people"]["rows"][number];
type Chosen = NonNullable<Loaded["chosen"]>;

/** The ticked people, or the one chosen, as a form's hidden fields. */
const peopleFields = (ids: string[]) =>
  ids.map((id) => <input key={id} type="hidden" name="userId" value={id} />);

/** One action for the people chosen: a form sent to the page, which says what happened above the list. */
function ActionRow({
  to,
  intent,
  ids,
  icon,
  label,
  danger,
}: {
  to: string;
  intent: string;
  ids: string[];
  icon: "mail" | "send" | "x";
  label: string;
  danger?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  return (
    <Form method="post" action={to} preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      {peopleFields(ids)}
      <button type="submit" className={`k-bi ${danger ? "out" : ""}`} disabled={busy}>
        <KIcon name={icon} size={16} />
        {label}
      </button>
    </Form>
  );
}

/** Enrolling the people ticked on a course, from the panel: the course is asked for in place. */
function EnrolChosen({ to, ids, l }: { to: string; ids: string[]; l: Loaded }) {
  const busy = useNavigation().state !== "idle";
  return (
    <details className="k-sp-more">
      <summary className="k-bi">
        <KIcon name="plus" size={16} />
        Enrol them on a course
      </summary>
      <Form method="post" action={to} preventScrollReset className="k-bi-form">
        <input type="hidden" name="intent" value="enrol" />
        <input type="hidden" name="who" value="ticked" />
        {peopleFields(ids)}
        <label htmlFor="panel-enrol-course" className="k-label">
          The course to enrol them on
        </label>
        <select id="panel-enrol-course" name="courseId" required defaultValue="" className="k-select">
          <option value="" disabled>
            Choose a course…
          </option>
          {l.published.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
          Enrol {plural(ids.length, "person", "people")}
        </button>
      </Form>
    </details>
  );
}

function PersonCourses({ p }: { p: Chosen }) {
  if (p.courseList.length === 0) return <p className="mx-3 text-(--ink2)">Not on any course.</p>;
  return (
    <ul className="k-sp-rows">
      {p.courseList.map((c) => (
        <li key={c.id}>
          <div className="min-w-0">
            {c.title}
            <small>
              {c.status === "Complete"
                ? "Finished"
                : c.daysLate
                  ? `Was due ${shortDate(c.due)}`
                  : c.status === "Not started"
                    ? `Not started${c.due ? `, due ${shortDate(c.due)}` : ""}`
                    : `${c.percent}% done${c.due ? `, due ${shortDate(c.due)}` : ""}`}
            </small>
          </div>
          {c.daysLate ? (
            <span className="late">
              {c.daysLate} {c.daysLate === 1 ? "day" : "days"} late
            </span>
          ) : c.status === "Complete" ? (
            <em>
              <KIcon name="tick" size={16} />
              <span className="sr-only">Done</span>
            </em>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The right panel: the person chosen in the list (their courses, what is late, their welcome email and their
 * actions), or, with several ticked, the actions for all of them. The frame draws it outside the page, so it reads
 * what is chosen from the address and sends its forms to the page's own address.
 */
function GroupPanel({ l }: { l: Loaded }) {
  const location = useLocation();
  const sel = useSelection(
    l.people.rows.map((r) => r.id),
    l.people.total,
  );
  const to = `/manage/${l.group.id}${location.search}`;
  const person = sel.ids.length <= 1 ? l.chosen : null;
  const row = person ? l.people.rows.find((r) => r.id === person.id) : undefined;

  if (person) {
    const late = person.courseList.filter((c) => c.daysLate).length;
    return (
      <PanelBody
        foot={
          <Link to={`/manage/${l.group.id}/people/${person.id}`} className="k-btn k-btn-pri">
            Open full page<span className="sr-only"> for {person.name}</span>
          </Link>
        }
      >
        <PanelHead lead={<Avatar name={person.name} />} title={person.name} sub={person.email} />
        <PanelFacts
          facts={[
            {
              name: "Overdue",
              value: late ? <Tag tone="bad">{plural(late, "course", "courses")}</Tag> : "None",
            },
            { name: "Last signed in", value: day(person.lastSignedInAt) },
            {
              name: "Welcome email",
              value: row ? <Tag tone={tone[row.welcome]}>{welcomeText[row.welcome]}</Tag> : "",
            },
          ]}
        />
        <h4 className="k-sp-cap">
          <Term text={"Courses"} />
        </h4>
        <PersonCourses p={person} />
        <section aria-label="Actions">
          <h4 className="k-sp-cap">Actions</h4>
          <div className="k-bulk">
            <ActionRow
              to={to}
              intent="welcome"
              ids={[person.id]}
              icon="mail"
              label="Send the welcome email"
            />
            <ActionRow to={to} intent="link" ids={[person.id]} icon="send" label="Send a sign-in link" />
            <ActionRow
              to={to}
              intent="remove"
              ids={[person.id]}
              icon="x"
              label={`Remove from ${l.group.name}`}
              danger
            />
          </div>
        </section>
      </PanelBody>
    );
  }

  if (sel.count > 0)
    return (
      <PanelBody>
        <section aria-label="Actions for the people selected">
          <div className="k-sp-sel">
            <p aria-live="polite">{sel.count.toLocaleString("en-GB")} selected</p>
            <button type="button" onClick={sel.clear}>
              Clear selection
            </button>
          </div>
          <div className="k-bulk">
            <EnrolChosen to={to} ids={sel.ids} l={l} />
            <ActionRow to={to} intent="welcome" ids={sel.ids} icon="mail" label="Send the welcome email" />
            <ActionRow to={to} intent="link" ids={sel.ids} icon="send" label="Send a sign-in link" />
          </div>
          <p className="k-sp-note">
            What you choose applies to everyone selected. People are enrolled only on a course that is open to
            them.
          </p>
        </section>
      </PanelBody>
    );

  return (
    <PanelBody>
      <PanelNone>Choose someone to see them here. Tick several to act on them together.</PanelNone>
    </PanelBody>
  );
}

/** Enrol on a course: the people ticked in the list, or everyone in the group. */
function EnrolPopup({ l, refusal }: { l: Loaded; refusal: string | null }) {
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  const ticked = selectionOf(
    location.search,
    l.people.rows.map((r) => r.id),
    l.people.total,
  ).ids;
  return (
    <Popup
      label={<Term text={"Enrol on a course"} />}
      openerClassName="k-btn k-btn-alt"
      openerAttrs={{ "data-tour": "team-enrol" }}
      title={`Enrol people in ${l.group.name}`}
      refusal={refusal}
    >
      <Form method="post" preventScrollReset className="space-y-3">
        <input type="hidden" name="intent" value="enrol" />
        {peopleFields(ticked)}
        <div className="space-y-1">
          <label htmlFor="enrol-course" className="k-label">
            <Term text={"Course"} />
          </label>
          <select id="enrol-course" name="courseId" required defaultValue="" className="k-select">
            <option value="" disabled>
              Choose a course…
            </option>
            {l.published.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="space-y-1">
          <legend className="k-label">Who</legend>
          <label className="flex min-h-10 items-center gap-2">
            <input
              type="radio"
              name="who"
              value="ticked"
              defaultChecked
              className="h-5 w-5 accent-(--accf)"
            />{" "}
            The people ticked in the list ({ticked.length})
          </label>
          <label className="flex min-h-10 items-center gap-2">
            <input type="radio" name="who" value="everyone" className="h-5 w-5 accent-(--accf)" /> Everyone in{" "}
            {l.group.name}
          </label>
        </fieldset>
        <PopupActions>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Enrol
          </button>
        </PopupActions>
      </Form>
    </Popup>
  );
}

export default function ManageGroup({ loaderData, actionData }: Route.ComponentProps) {
  const l = loaderData;
  const { group, people, figures, q } = l;
  const refusal = actionData?.error ? actionData.message : null;
  const inPopup = useRefusalInPopup();
  const location = useLocation();
  // Adding a person is sent from the box in the top bar; what happened is said here, above the list.
  const added = useFetcher<{ message: string; error: boolean }>({ key: ADD }).data;
  useOpenWhenChosen(l.chosen?.id);

  const tiles: [string, string][] = [
    ["People", String(figures.people)],
    ["Not signed in yet", String(figures.notSignedIn)],
    ["Courses in progress", String(figures.inProgress)],
    ["Overdue", String(figures.overdue)],
    ["Completed this year", String(figures.completedThisYear)],
    ["Average exam score", figures.averageExam === null ? "–" : `${figures.averageExam}%`],
  ];
  const pageLink = (n: number) =>
    `/manage/${group.id}${withoutSelection(location.search, { page: String(n) })}`;
  const columns: ListColumn<Row>[] = [
    { header: "Name", main: true, sort: "name", cell: (p) => <Avatar name={p.name} /> },
    { header: "Email", wide: true, cell: (p) => <span className="k-dim">{p.email}</span> },
    { header: "Courses", sort: "courses", num: true, cell: (p) => p.courses },
    {
      header: "Overdue",
      keep: true,
      cell: (p) => (p.overdue ? <Tag tone="bad">{p.overdue} overdue</Tag> : <span className="k-dim">–</span>),
    },
    { header: "Last signed in", sort: "last", num: true, wide: true, cell: (p) => day(p.lastSignedInAt) },
    {
      header: "Welcome email",
      cell: (p) => <Tag tone={tone[p.welcome]}>{welcomeText[p.welcome]}</Tag>,
    },
  ];

  return (
    <div className="k-page k-lp" data-group-people="">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the group's name, its line and the main button are here instead. */}
        <div className="k-phead">
          <h1>{group.name}</h1>
          <p className="k-lead">{subLine(l)}</p>
          <div className="k-pacts k-pfoot">
            <AddPerson l={l} />
          </div>
        </div>
        <p className="k-cs">
          You look after <strong>{group.name}</strong>
          {group.ref ? ` (Ref No ${group.ref})` : ""}. You see and manage only its people. People you add join{" "}
          {group.name} as learners.
        </p>
        <FigureStrip
          label="Figures"
          figures={tiles.map(([label, value]) => ({
            label,
            value,
            bad: label === "Overdue" && figures.overdue > 0,
          }))}
        />
        {/* A refusal is said inside the Add person box, where it can be put right. */}
        {added && !added.error && (
          <p role="status" className="k-note k-note-ok">
            {added.message}
          </p>
        )}
        {actionData && "removed" in actionData && actionData.removed ? (
          <UndoNote
            key={actionData.removed.changeId}
            message={`${actionData.removed.name} is out of ${group.name}. Their account and learning are kept.`}
            fields={{ intent: "put-back", changeId: actionData.removed.changeId }}
            undoLabel={`Undo: put ${actionData.removed.name} back in ${group.name}`}
            takeFocus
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
      </div>

      <div className="k-ltools">
        <Form
          method="post"
          action="/search-words"
          role="search"
          aria-label="Find people"
          className="flex min-w-[9rem] flex-1 items-center gap-2"
          preventScrollReset
        >
          {l.sort.by !== "name" || l.sort.down ? (
            <input type="hidden" name="sort" value={`${l.sort.down ? "-" : ""}${l.sort.by}`} />
          ) : null}
          <label className="k-search">
            <KIcon name="search" size={16} />
            <span className="sr-only">Search people</span>
            <input id="people-q" name="q" type="search" defaultValue={q} placeholder="Search people" />
          </label>
        </Form>
        {/* Outside the search form: the box holds a form of its own. */}
        <EnrolPopup l={l} refusal={refusal} />
      </div>

      <SelectTable
        caption={`People in ${group.name}`}
        one="person"
        rows={people.rows}
        total={people.total}
        columns={columns}
        sort={l.sort}
        second={(p) =>
          `${plural(p.courses, "course", "courses")} · welcome ${welcomeText[p.welcome].toLowerCase()}`
        }
        empty={
          q ? (
            <>
              <span>Nobody matches.</span>
              <Link to={`/manage/${group.id}`} className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <EmptyState
              icon="people"
              title={`Nobody is in ${group.name} yet`}
              line="People you add with Add person are listed here, with how each is getting on with their courses."
            />
          )
        }
        footer={
          people.pages > 1 ? (
            <nav aria-label="Pages of people" className="k-pager">
              <p>
                Page {people.page} of {people.pages}
              </p>
              <div className="k-pages">
                {people.page > 1 ? (
                  <Link to={pageLink(people.page - 1)}>Previous</Link>
                ) : (
                  <span aria-disabled="true">Previous</span>
                )}
                {people.page < people.pages ? (
                  <Link to={pageLink(people.page + 1)}>Next</Link>
                ) : (
                  <span aria-disabled="true">Next</span>
                )}
              </div>
            </nav>
          ) : null
        }
      />
    </div>
  );
}
