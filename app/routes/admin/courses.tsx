import "~/builder.css";
import { Form, Link, redirect, useLocation, useNavigation } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { CoursesHead } from "~/components/courses-tabs";
import { KIcon, type KIconName, Tag } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  PanelText,
  SelectTable,
  StandingStrip,
  type StripSegment,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { AskFirst } from "~/components/popup";
import { Term } from "~/components/term";
import { findEntry } from "~/config/catalogue";
import { type CourseState, stateLabel } from "~/config/course-model";
import { coursesViews } from "~/config/courses-views";
import { BIN_DAYS } from "~/config/recycle-bin";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { requireStaff, reviewedCourseIds } from "~/server/admin.server";
import { changeState, createCourse, listCourses } from "~/server/courses.server";
import { binCourse } from "~/server/recycle-bin.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/courses";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Row = Loaded["rows"][number];

/** The view's main button: a new course, or on Templates a new, empty template. */
function MainButton({ templates }: { templates: boolean }) {
  if (templates)
    return (
      // The top bar sits outside the page, so the form names where it goes.
      <Form method="post" action="/admin/courses?tab=templates">
        <input type="hidden" name="intent" value="new-template" />
        <button type="submit" className="k-btn k-btn-pri">
          <KIcon name="plus" size={16} />
          New template
        </button>
      </Form>
    );
  return (
    <Link to="/admin/courses/new" className="k-btn k-btn-pri">
      <KIcon name="plus" size={16} />
      <Term text={"New course"} />
    </Link>
  );
}
const countLine = (l: Loaded) =>
  l.templates
    ? `${l.rows.length} ${l.rows.length === 1 ? "template" : "templates"}`
    : `${l.rows.length} ${l.rows.length === 1 ? "course" : "courses"}${l.q || l.stand ? " match" : ""} · ${
        l.rows.filter((r) => r.publishedVersion !== null).length
      } live`;

/** The course or template the address says is chosen, from the rows the loader already has. */
const chosenIn = (l: Loaded, search: URLSearchParams | string) => {
  const id = oneChosen(search);
  return id ? (l.rows.find((r) => r.id === id) ?? null) : null;
};

// The top bar carries the view's name, how many there are and its main action, as on Question banks and the
// Recycle bin; the right panel shows the course chosen in the list.
export const handle: FrameHandle<Loaded> = {
  title: "Courses",
  guides: ["ADM-CRS-RF-01", "ADM-CRS-HT-02", "ADM-CRS-HT-03"],
  frame: {
    title: "heading",
    name: (l) => (l?.templates ? "Templates" : "Courses"),
    // Templates, like Question banks and the Recycle bin, is a view under Courses: Back leads to Courses.
    trail: (l) =>
      l?.templates ? { path: [{ label: "Courses", to: "/admin/courses" }], name: "Templates" } : undefined,
    sub: (l) => (l ? countLine(l) : null),
    actions: (l) => (l?.canManage ? <MainButton templates={l.templates} /> : null),
    panel: (l, at) =>
      l
        ? onePanel({
            label: l.templates ? "Template" : "Course",
            path: "/admin/courses",
            search: at.search,
            content: <CoursePanel d={l} />,
          })
        : undefined,
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.templates ? "Templates" : "Courses"} | Administration` }];
}

/** Choosing a course changes only the address's `sel`: every row's details are already here. */
export const shouldRevalidate = rowsRevalidate;

/**
 * Where a course stands, for the strip: each course in one part. Archived and live come before its state. Each part
 * has the colour its status mark has in the list (decision 61), as People's strip does: grey for a draft, amber while
 * it waits for review, the accent once approved, green when live, and the palest grey when archived.
 */
type Standing = "draft" | "in_review" | "approved" | "live" | "archived";
const standingOf = (r: { archived: boolean; publishedVersion: number | null; state: string }): Standing =>
  r.archived
    ? "archived"
    : r.publishedVersion !== null
      ? "live"
      : ((["draft", "in_review", "approved"] as const).find((s) => s === r.state) ?? "draft");
const STANDING: Record<
  Standing,
  { label: string; tone: StripSegment["tone"]; tag: "plain" | "warn" | "accent" | "ok" }
> = {
  draft: { label: "Draft", tone: "faint", tag: "plain" },
  in_review: { label: "In review", tone: "warn", tag: "warn" },
  approved: { label: "Approved", tone: "accent", tag: "accent" },
  live: { label: "Live", tone: "ok", tag: "ok" },
  archived: { label: "Archived", tone: "off", tag: "plain" },
};
const STANDINGS = Object.keys(STANDING) as Standing[];
const SORTS = ["title", "category", "author", "parts", "status", "changed"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, ["courses.manage", "courses.review"]);
  const url = new URL(request.url);
  // "New course" has its own page now: the start screen of the course builder.
  if (url.searchParams.get("new") === "1") throw redirect("/admin/courses/new");
  const templates = url.searchParams.get("tab") === "templates";
  const q = url.searchParams.get("q") ?? "";
  const want = url.searchParams.get("stand") ?? "";
  const stand = !templates && (STANDINGS as string[]).includes(want) ? (want as Standing) : "";
  // A course's category is kept as the key from the Categories and tags page: shown by its name.
  const { catalogue } = await loadSettings(services.db, services.siteName);
  const all = (await listCourses(services.db, { templates, q })).map((r) => ({
    ...r,
    // A key whose category is no longer on the site is shown as none, never as the code.
    category: r.category
      ? (findEntry(catalogue.categories, r.category)?.name ??
        (/^c-[0-9a-f]{6,}$/.test(r.category) ? "" : r.category))
      : r.category,
  }));
  // A reviewer sees only the courses they were asked to review (security review M1).
  const mine = user.permissions.includes("courses.manage")
    ? null
    : await reviewedCourseIds(services.db, user.id);
  const seen = (mine ? all.filter((r) => mine.has(r.id)) : all).map(({ createdBy: _, ...r }) => ({
    ...r,
    name: r.title,
    // Who made it, where that was recorded and the person is still on the site.
    author: r.author ?? "",
    updatedAt: r.updatedAt.toISOString(),
    archived: Boolean(r.archivedAt),
  }));
  // The strip counts what the search leaves; the part chosen then narrows the list.
  const standings = Object.fromEntries(
    STANDINGS.map((s) => [s, seen.filter((r) => standingOf(r) === s).length]),
  ) as Record<Standing, number>;
  // With no order asked for, the list keeps its own: archived courses last, the latest change first.
  const raw = url.searchParams.get("sort");
  const sort = listSort(raw, SORTS, { by: "changed", down: true });
  const shown = seen.filter((r) => !stand || standingOf(r) === stand);
  const rows = raw
    ? sortRows(shown, sort, {
        title: (r) => r.title,
        category: (r) => r.category,
        author: (r) => r.author,
        parts: (r) => r.modules,
        status: (r) => STANDINGS.indexOf(standingOf(r)),
        changed: (r) => r.updatedAt,
      })
    : shown;
  return {
    templates,
    q,
    stand,
    sort,
    standings,
    // Only the views this person may open (rule B47): a reviewer is not offered Question banks or the Recycle bin.
    views: coursesViews(user.permissions),
    rows,
    canManage: user.permissions.includes("courses.manage"),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, user } = await requireStaff(services, request, "courses.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = String(form.get("id") ?? "");
  if (intent === "new-template") {
    const r = await createCourse(services.db, actor, { shape: "blank", title: "", asTemplate: true });
    if (!r.ok) return { message: r.message, error: true, done: "" };
    throw redirect(`/admin/courses/${r.id}?stage=design&open=home`);
  }
  if (intent === "copy" || intent === "template" || intent === "use") {
    const r = await createCourse(services.db, actor, { copyOf: id, asTemplate: intent === "template" });
    if (!r.ok) return { message: r.message, error: true, done: "" };
    throw redirect(`/admin/courses/${r.id}`);
  }
  if (intent === "archive" || intent === "restore") {
    const r = await changeState(services.db, actor, user.permissions, id, intent);
    return { message: r.message, error: !r.ok, done: r.ok ? intent : "" };
  }
  if (intent === "delete") {
    // Deleting puts it in the recycle bin, from which it can be restored for 30 days (decision 0067).
    const r = await binCourse(services.db, actor, id);
    return { message: r.message, error: !r.ok, done: r.ok ? "bin" : "" };
  }
  return { message: "That action is not recognised.", error: true, done: "" };
}

const changed = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });

/** The course's state, and its live version, as status marks in the strip's colours. */
function StateMarks({ r }: { r: Row }) {
  const state = (["draft", "in_review", "approved"] as const).find((s) => s === r.state) ?? "draft";
  return (
    <span className="b-tags">
      {r.archived ? (
        <Tag>Archived</Tag>
      ) : (
        <Tag tone={STANDING[state].tag}>{stateLabel[r.state as CourseState] ?? r.state}</Tag>
      )}
      {r.publishedVersion !== null && (
        <>
          {/* Two states, apart on screen and said apart. */}
          <span className="sr-only">, </span>
          <Tag tone="ok">Live: version {r.publishedVersion}</Tag>
        </>
      )}
    </span>
  );
}

/** Who made the course, or that it was not recorded (courses made before authors were kept). */
const Author = ({ r }: { r: Row }) => (r.author ? r.author : <span className="k-dim">Not recorded</span>);

/** The copy and template actions the course builder's More menu has; deleting and archiving follow in the panel. */
function courseActions(templates: boolean) {
  const out: { intent: string; label: string; icon: KIconName }[] = [];
  out.push({ intent: "copy", label: templates ? "Copy this template" : "Copy this course", icon: "copy" });
  if (templates) out.push({ intent: "use", label: "New course from this template", icon: "plus" });
  else out.push({ intent: "template", label: "Save as a template", icon: "plus" });
  return out;
}

/**
 * The right panel: the course or template chosen in the list, with its state, live version, category, author, parts
 * and last change, then Open, Preview as learner and its other actions. Delete asks first and puts it in the recycle
 * bin; a course that has been published is archived instead, so its learners' records are kept. The forms are the
 * page's own, so they work before scripts load.
 */
function CoursePanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const r = chosenIn(d, location.search);
  if (!r)
    return (
      <PanelBody>
        <PanelNone>
          {d.templates ? "Choose a template to see it here." : "Choose a course to see it here."}
        </PanelNone>
      </PanelBody>
    );
  // The page's address goes with each form, so it stays on the view it was on.
  const here = `/admin/courses${location.search}`;
  const noun = d.templates ? "template" : "course";
  const deletable = d.templates || r.publishedVersion === null;
  return (
    <PanelBody
      foot={
        <>
          <Link to={`/admin/courses/${r.id}`} className="k-btn k-btn-pri">
            Open<span className="sr-only"> {r.title}</span>
          </Link>
          <Link to={`/admin/courses/${r.id}/preview`} className="k-btn k-btn-alt">
            Preview as learner
          </Link>
        </>
      }
    >
      <PanelHead
        lead={<CourseIcon icon={r.icon} courseId={r.id} size={44} />}
        title={r.title}
        sub={d.templates ? "Template" : undefined}
      />
      <PanelFacts
        facts={[
          ...(d.templates ? [] : [{ name: "Status", value: <StateMarks r={r} /> }]),
          { name: "Category", value: r.category || <span className="k-dim">None</span> },
          { name: "Author", value: <Author r={r} /> },
          { name: "Modules", value: String(r.modules) },
          { name: "Last changed", value: changed(r.updatedAt) },
        ]}
      />
      {d.canManage && (
        <section aria-label="Actions">
          <h4 className="k-sp-cap">Actions</h4>
          <div className="k-bulk">
            {courseActions(d.templates).map((a) => (
              <Form key={a.intent} method="post" action={here}>
                <input type="hidden" name="intent" value={a.intent} />
                <input type="hidden" name="id" value={r.id} />
                <button type="submit" className="k-bi" disabled={busy}>
                  <KIcon name={a.icon} size={16} />
                  {a.label}
                </button>
              </Form>
            ))}
            {deletable && (
              <AskFirst
                label={
                  <>
                    <KIcon name="trash" size={16} />
                    Delete this {noun}
                  </>
                }
                openerClassName="k-bi out"
                title={`Delete this ${noun}?`}
                says={
                  <>
                    “{r.title}” moves to the recycle bin, where nobody can open it. You can restore it from
                    there for {BIN_DAYS} days, with everything it had; after that it is deleted for good.
                  </>
                }
                confirm={`Delete this ${noun}`}
                fields={{ intent: "delete", id: r.id }}
                action={here}
                disabled={busy}
              />
            )}
            {!d.templates && (
              <Form method="post" action={here}>
                <input type="hidden" name="intent" value={r.archived ? "restore" : "archive"} />
                <input type="hidden" name="id" value={r.id} />
                <button type="submit" className="k-bi" disabled={busy}>
                  <KIcon name={r.archived ? "restore" : "archive"} size={16} />
                  {r.archived ? "Unarchive this course" : "Archive this course"}
                </button>
              </Form>
            )}
          </div>
          {!deletable && (
            <PanelText>
              A course that has been published is archived rather than deleted, so its learners’ records are
              kept.
            </PanelText>
          )}
        </section>
      )}
    </PanelBody>
  );
}

/** The courses, or the templates: each opens in the course builder (docs/features/course-builder.md). */
export default function Courses({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const { rows, templates, canManage, q } = d;
  const location = useLocation();
  // Choosing a course opens the panel if it was folded away; on a tablet it slides over the list.
  useOpenWhenChosen(chosenIn(d, location.search)?.id);
  const noun = templates ? "templates" : "courses";
  const filtered = Boolean(q || d.stand);
  const sortValue = d.sort ? sortParam(d.sort) : "";
  const asked = new URLSearchParams(location.search).get("sort") ?? "";
  const columns: ListColumn<Row>[] = [
    {
      header: templates ? "Template" : "Course",
      main: true,
      sort: "title",
      cell: (r) => <CourseIcon icon={r.icon} courseId={r.id} size={28} />,
    },
    {
      header: "Category",
      sort: "category",
      wide: true,
      cell: (r) => r.category || <span className="k-dim">None</span>,
    },
    { header: "Author", sort: "author", wide: true, cell: (r) => <Author r={r} /> },
    { header: "Modules", sort: "parts", num: true, cell: (r) => r.modules },
    ...(templates
      ? []
      : [{ header: "Status", sort: "status", keep: true, cell: (r: Row) => <StateMarks r={r} /> }]),
    { header: "Changed", sort: "changed", num: true, cell: (r) => changed(r.updatedAt) },
  ];
  const segments: StripSegment[] = STANDINGS.map((s) => ({
    key: s,
    label: STANDING[s].label,
    tone: STANDING[s].tone,
    count: d.standings[s],
  }));
  const standing = segments.reduce((n, s) => n + s.count, 0);
  // After a deletion, the way to the recycle bin; after archiving, the way to the archive.
  const more =
    actionData?.done === "bin" ? (
      <Link className="b-lnk" to="/admin/courses/bin">
        Open the recycle bin
      </Link>
    ) : actionData?.done === "archive" ? (
      <Link className="b-lnk" to="/admin/courses?stand=archived">
        Show archived courses
      </Link>
    ) : null;
  return (
    <div className="k-page k-lp">
      <CoursesHead
        current={templates ? "templates" : "courses"}
        views={d.views}
        title={templates ? "Templates" : "Courses"}
        count={countLine(d)}
        lead={
          templates
            ? "Starting points for new courses. To use one, choose New course, then Start from a template."
            : // Archived is a part of the strip over the list, there only once a course is archived.
              `A course that has been published is archived, never deleted, so its learners’ records are kept.${
                d.standings.archived > 0 ? " Choose Archived, above the list, to see the archive." : ""
              }`
        }
        main={canManage ? <MainButton templates={templates} /> : undefined}
        message={actionData ? { ...actionData, more } : null}
      />
      {!templates && standing > 0 && (
        <StandingStrip
          figure={standing}
          noun={standing === 1 ? "course" : "courses"}
          name="Where every course stands"
          param="stand"
          chosen={d.stand}
          segments={segments}
          keep={{ q, sort: asked ? sortValue : "" }}
        />
      )}
      <Form method="get" role="search" aria-label={`Find ${noun}`} className="k-ltools" preventScrollReset>
        {templates && <input type="hidden" name="tab" value="templates" />}
        {d.stand && <input type="hidden" name="stand" value={d.stand} />}
        {asked && <input type="hidden" name="sort" value={sortValue} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search {noun}</span>
          <input id="course-q" name="q" type="search" defaultValue={q} placeholder={`Search ${noun}`} />
        </label>
      </Form>
      <SelectTable
        caption={templates ? "Templates" : "Courses"}
        one={templates ? "template" : "course"}
        rows={rows}
        total={rows.length}
        columns={columns}
        sort={asked ? d.sort : { by: "", down: false }}
        pick={false}
        second={(r) =>
          [
            templates ? "" : r.archived ? "Archived" : stateLabel[r.state as CourseState],
            `${r.modules} ${r.modules === 1 ? "module" : "modules"}`,
            `changed ${changed(r.updatedAt)}`,
          ]
            .filter(Boolean)
            .join(" · ")
        }
        empty={
          filtered ? (
            <>
              <span>No {noun} match.</span>
              <Link
                to={templates ? "/admin/courses?tab=templates" : "/admin/courses"}
                className="k-btn k-btn-alt k-btn-sm"
              >
                Clear the filters
              </Link>
            </>
          ) : templates ? (
            "No templates yet. Choose New template, or open a course and choose Save as a template."
          ) : canManage ? (
            // The way to start one is in the empty list itself, not only at the top of the page.
            <>
              <span>No courses yet.</span>
              <Link to="/admin/courses/new" className="k-btn k-btn-pri k-btn-sm" data-first-course="">
                <KIcon name="plus" size={16} />
                Start your first course
              </Link>
            </>
          ) : (
            "No courses yet."
          )
        }
      />
    </div>
  );
}
