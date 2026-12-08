import { data, Form, Link, useLocation, useNavigation } from "react-router";
import { EmptyState } from "~/components/empty-state";
import { secondaryButton } from "~/components/forms";
import { KIcon, PhoneHead } from "~/components/kanati";
import { StatusPill } from "~/components/learning";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  Progress,
  SelectTable,
  StandingStrip,
  type StripSegment,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { LiveSay } from "~/components/live-say";
import { AskFirst, Popup, PopupActions, ReasonField } from "~/components/popup";
import { Term } from "~/components/term";
import { groups } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortRows } from "~/lib/list-sort";
import { useTerms } from "~/lib/terms";
import { courseStep } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { getCourse } from "~/server/courses.server";
import {
  assignGroup,
  courseGroupList,
  courseLearners,
  enrolPeople,
  extraAttempt,
  removeEnrolment,
  setDueDate,
  unassignGroup,
} from "~/server/learning.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-learners";

type Loaded = Awaited<ReturnType<typeof loader>>;

const pathOf = (l: Pick<Loaded, "course">) => `/admin/courses/${l.course.id}/learners`;
const countLine = (l: Loaded) =>
  `${l.everyone.toLocaleString("en-GB")} enrolled${
    l.course.publishedVersion !== null
      ? ` · version ${l.course.publishedVersion} is live`
      : " · not published yet"
  }`;

/**
 * Enrol people: the page's one main button, in the top bar (and under the heading on a phone). It opens both ways
 * of enrolling: by email address, and every group whose people are enrolled, with the way to stop one.
 */
function EnrolPeople({ l }: { l: Loaded }) {
  const { terms } = useTerms();
  const busy = useNavigation().state !== "idle";
  const action = pathOf(l);
  return (
    <Popup
      label={
        <>
          <KIcon name="plus" size={16} />
          Enrol people
        </>
      }
      openerClassName="k-btn k-btn-pri"
      title={`Enrol people on ${l.course.title}`}
    >
      <div className="space-y-5">
        <Form method="post" action={action} className="space-y-2">
          <input type="hidden" name="intent" value="enrol" />
          <label htmlFor="enrol-emails" className="k-label">
            Email addresses
          </label>
          <textarea id="enrol-emails" name="emails" required rows={4} className="k-field h-auto py-2" />
          <p className="k-hint">One or many, one per line. Or paste a column from a spreadsheet.</p>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Enrol
          </button>
        </Form>
        <section aria-labelledby="enrol-groups-h" className="space-y-2">
          <h3 id="enrol-groups-h" className="k-label">
            {terms.groups}
          </h3>
          <p className="k-hint">
            <Term text={"Everyone in these groups is enrolled, including people who join later."} />
          </p>
          {l.assigned.length > 0 && (
            <ul className="space-y-1" aria-label="Groups enrolled">
              {l.assigned.map((g) => (
                <li key={g.id} className="flex min-h-10 items-center justify-between gap-2">
                  {g.name}
                  <Form method="post" action={action}>
                    <input type="hidden" name="intent" value="ungroup" />
                    <input type="hidden" name="groupId" value={g.id} />
                    <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                      Stop<span className="sr-only"> enrolling {g.name}</span>
                    </button>
                  </Form>
                </li>
              ))}
            </ul>
          )}
          {/* Back to "Add a group…" after each one is added, so a second click can't enrol the next group. */}
          <Form key={l.assigned.length} method="post" action={action} className="flex gap-2">
            <input type="hidden" name="intent" value="group" />
            <label htmlFor="enrol-group" className="sr-only">
              <Term text={"Group to enrol"} />
            </label>
            <select id="enrol-group" name="groupId" className="k-select flex-1" required defaultValue="">
              <option value="" disabled>
                Add a group…
              </option>
              {l.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button type="submit" className={secondaryButton} disabled={busy}>
              Add
            </button>
          </Form>
        </section>
      </div>
      <PopupActions />
    </Popup>
  );
}

// The top bar names the course's learners, counts them and carries Enrol people; the right panel shows the
// learner chosen in the list, with their actions.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Learners",
  guides: ["ADM-CRS-HT-01"],
  frame: {
    title: "heading",
    name: (l) => (l ? `${l.course.title}: learners` : "Learners"),
    sub: (l) => (l ? countLine(l) : null),
    actions: (l) => (l?.canManage && l.course.publishedVersion !== null ? <EnrolPeople l={l} /> : null),
    trail: (l) => (l ? { path: [courseStep(l.course)] } : undefined),
    panel: (l, at) =>
      l
        ? onePanel({ label: "Learner", path: pathOf(l), search: at.search, content: <LearnerPanel d={l} /> })
        : undefined,
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Learners | ${loaderData?.course.title ?? "Course"} | Administration` }];
}

/** Every learner is in the loader's data: choosing one does not fetch the list again. */
export const shouldRevalidate = rowsRevalidate;

/** Where a learner stands, in the address's words, the list's words and the strip's shades. */
const STANDING = [
  { key: "not-started", status: "Not started", tone: "faint" },
  { key: "in-progress", status: "In progress", tone: "mid" },
  { key: "due-soon", status: "Due soon", tone: "mid" },
  { key: "overdue", status: "Overdue", tone: "bad" },
  { key: "complete", status: "Complete", tone: "strong" },
  { key: "left", status: "Left", tone: "off" },
] as const satisfies readonly { key: string; status: string; tone: StripSegment["tone"] }[];

const SORTS = ["name", "group", "status", "progress", "due", "how"] as const;

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user, sessionId } = await requireStaff(services, request, ["courses.manage", "people.manage"]);
  const course = await getCourse(services.db, params.courseId);
  if (!course || course.isTemplate) throw data("That course could not be found.", { status: 404 });
  const [learners, assigned, allGroups] = await Promise.all([
    courseLearners(services.db, course.id),
    courseGroupList(services.db, course.id),
    services.db.select({ id: groups.id, name: groups.name }).from(groups).orderBy(groups.name),
  ]);
  // The search, the status and the order are in the address, so the list survives a reload and can be shared.
  const url = new URL(request.url);
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const q = (await searchWords(services.secret, sessionId, request)).trim();
  const asked = STANDING.find((s) => s.key === url.searchParams.get("status"));
  const sort = listSort(url.searchParams.get("sort"), SORTS, { by: "name", down: false });
  const found = learners.filter(
    (l) => !q || `${l.name} ${l.email} ${l.group}`.toLowerCase().includes(q.toLowerCase()),
  );
  // The strip counts where the learners the search leaves stand, whichever status is chosen.
  const standing = Object.fromEntries(
    STANDING.map((s) => [s.key, found.filter((l) => l.status === s.status).length]),
  ) as Record<(typeof STANDING)[number]["key"], number>;
  const rank = (status: string) => STANDING.findIndex((s) => s.status === status);
  return {
    course: { id: course.id, title: course.title, publishedVersion: course.publishedVersion },
    learners: sortRows(asked ? found.filter((l) => l.status === asked.status) : found, sort, {
      name: (l) => l.name,
      group: (l) => l.group,
      status: (l) => rank(l.status),
      progress: (l) => l.percent,
      due: (l) => l.due,
      how: (l) => howEnrolled[l.source] ?? l.source,
    }),
    everyone: learners.length,
    standing,
    filters: { q, status: asked?.key ?? "" },
    sort,
    canPeople: user.permissions.includes("people.manage"),
    assigned,
    groups: allGroups.filter((g) => !assigned.some((a) => a.id === g.id)),
    canManage: user.permissions.includes("courses.manage") || user.permissions.includes("people.manage"),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, ["courses.manage", "people.manage"]);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = params.courseId;
  const enrolment = String(form.get("enrolmentId") ?? "");
  const r =
    intent === "enrol"
      ? await enrolPeople(services.db, actor, id, String(form.get("emails") ?? "").split(/[\s,;]+/))
      : intent === "group"
        ? await assignGroup(services.db, actor, id, String(form.get("groupId") ?? ""))
        : intent === "ungroup"
          ? await unassignGroup(services.db, actor, id, String(form.get("groupId") ?? ""))
          : intent === "due"
            ? await setDueDate(services.db, actor, id, enrolment, String(form.get("due") ?? ""))
            : intent === "remove"
              ? await removeEnrolment(services.db, actor, id, enrolment)
              : intent === "attempt"
                ? await extraAttempt(
                    services.db,
                    actor,
                    id,
                    enrolment,
                    String(form.get("itemId") ?? ""),
                    String(form.get("reason") ?? ""),
                    services.secret,
                  )
                : { ok: false as const, message: "That action is not recognised." };
  return { message: r.message, error: !r.ok };
}

const howEnrolled: Record<string, string> = { admin: "Administrator", group: "Group", self: "Chose it" };
const short = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });

type Row = Loaded["learners"][number];

const Status = ({ status }: { status: Row["status"] }) =>
  status === "Left" ? <span className="k-tag">Left</span> : <StatusPill status={status} />;

/**
 * The right panel: the learner chosen in the list (their status, progress, due date and how they were enrolled),
 * with what can be done for them: a new due date, another attempt at an exam (with a reason) and taking them off
 * the course. Each is sent to the page, which says what happened above the list.
 */
function LearnerPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const l = d.learners.find((x) => x.enrolmentId === oneChosen(location.search));
  if (!l)
    return (
      <PanelBody>
        <PanelNone>Choose a learner to see how they are getting on and change their due date.</PanelNone>
      </PanelBody>
    );
  // Sent to the page as it is, so the same learner stays chosen after a change.
  const here = `${pathOf(d)}${location.search}`;
  return (
    <PanelBody
      foot={
        d.canPeople ? (
          <Link to={`/admin/people/${l.userId}`} className="k-btn k-btn-pri">
            Open full page
          </Link>
        ) : undefined
      }
    >
      <PanelHead title={l.name} sub={l.email} />
      <PanelFacts
        facts={[
          { name: "Status", value: <Status status={l.status} /> },
          { name: "Progress", value: `${l.percent}%` },
          { name: "Due", value: l.due ? short(l.due) : <span className="k-dim">No due date</span> },
          { name: "Group", value: l.group || <span className="k-dim">None</span> },
          { name: "How enrolled", value: howEnrolled[l.source] ?? l.source },
          { name: "Version", value: String(l.version) },
        ]}
      />
      {d.canManage && (
        <section aria-label={`Actions for ${l.name}`}>
          <h4 className="k-sp-cap">Actions</h4>
          <Form method="post" action={here} className="k-sp-form">
            <input type="hidden" name="intent" value="due" />
            <input type="hidden" name="enrolmentId" value={l.enrolmentId} />
            <label htmlFor={`due-${l.enrolmentId}`} className="k-label">
              Due date for {l.name}
            </label>
            <div>
              <input
                id={`due-${l.enrolmentId}`}
                key={l.enrolmentId}
                name="due"
                type="date"
                defaultValue={l.due?.slice(0, 10) ?? ""}
                className="k-field"
              />
              <button type="submit" className={secondaryButton} disabled={busy}>
                Save the due date
              </button>
            </div>
          </Form>
          <div className="k-bulk">
            {l.exams.map((ex) => (
              <AskFirst
                key={ex.id}
                label={
                  <>
                    <KIcon name="plus" size={16} />
                    Give {l.name} another attempt at {ex.title}
                  </>
                }
                openerClassName="k-bi"
                title={`Give ${l.name} another attempt at ${ex.title}?`}
                says="They can take the exam once more. Any reason you give is recorded with it."
                confirm="Give another attempt"
                safe
                action={here}
                fields={{ intent: "attempt", enrolmentId: l.enrolmentId, itemId: ex.id }}
                extra={<ReasonField />}
                disabled={busy}
              />
            ))}
            <Form method="post" action={`${pathOf(d)}${withoutSelection(location.search)}`}>
              <input type="hidden" name="intent" value="remove" />
              <input type="hidden" name="enrolmentId" value={l.enrolmentId} />
              <button type="submit" className="k-bi out" disabled={busy}>
                <KIcon name="x" size={16} />
                Remove {l.name} from the course
              </button>
            </Form>
          </div>
        </section>
      )}
    </PanelBody>
  );
}

export default function CourseLearners({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const { course, learners } = d;
  const location = useLocation();
  useOpenWhenChosen(learners.find((x) => x.enrolmentId === oneChosen(location.search))?.enrolmentId);
  const path = pathOf(d);
  const filtered = Boolean(d.filters.q || d.filters.status);
  const rows = learners.map((l) => ({ ...l, id: l.enrolmentId }));
  const segments: StripSegment[] = STANDING.map((s) => ({
    key: s.key,
    label: s.status,
    tone: s.tone,
    count: d.standing[s.key] ?? 0,
  }));
  const standing = segments.reduce((n, s) => n + s.count, 0);
  const sortValue = `${d.sort.down ? "-" : ""}${d.sort.by}`;
  const columns: ListColumn<(typeof rows)[number]>[] = [
    { header: "Learner", main: true, sort: "name", cell: () => null },
    {
      header: "Group",
      sort: "group",
      wide: true,
      cell: (l) => l.group || <span className="k-dim">None</span>,
    },
    { header: "Status", sort: "status", keep: true, cell: (l) => <Status status={l.status} /> },
    {
      header: "Progress",
      sort: "progress",
      num: true,
      cell: (l) => <Progress done={l.percent} of={100} />,
    },
    {
      header: "Due",
      sort: "due",
      num: true,
      cell: (l) => (l.due ? short(l.due) : <span className="k-dim">None</span>),
    },
    { header: "How enrolled", sort: "how", wide: true, cell: (l) => howEnrolled[l.source] ?? l.source },
  ];
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        <PhoneHead title={`${course.title}: learners`} sub={countLine(d)} foot>
          {d.canManage && course.publishedVersion !== null && <EnrolPeople l={d} />}
        </PhoneHead>
        <LiveSay message={actionData?.message} urgent={Boolean(actionData?.error)} token={actionData} />
        {actionData?.message && (
          <p className={`k-note ${actionData.error ? "k-note-bad" : "k-note-ok"}`}>{actionData.message}</p>
        )}
        {course.publishedVersion === null && (
          <p className="k-note">
            <Term text={"This course has not been published yet. Publish it before enrolling anyone."} />
          </p>
        )}
      </div>

      {d.everyone > 0 && (
        <StandingStrip
          figure={standing}
          noun={standing === 1 ? "learner" : "learners"}
          name="Where every learner stands"
          param="status"
          chosen={d.filters.status}
          segments={segments}
          keep={{ q: d.filters.q, sort: sortValue === "name" ? "" : sortValue }}
        />
      )}

      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Find learners"
        className="k-ltools"
        preventScrollReset
      >
        {d.filters.status && <input type="hidden" name="status" value={d.filters.status} />}
        {sortValue !== "name" && <input type="hidden" name="sort" value={sortValue} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">
            <Term text={"Search learners"} />
          </span>
          <input name="q" type="search" defaultValue={d.filters.q} placeholder="Search learners" />
        </label>
      </Form>

      <SelectTable
        caption={`Learners on ${course.title}`}
        one="learner"
        pick={false}
        rows={rows}
        total={rows.length}
        columns={columns}
        sort={d.sort}
        second={(l) => `${l.percent}% done${l.due ? ` · due ${short(l.due)}` : ""}`}
        empty={
          filtered ? (
            <>
              <span>Nobody matches.</span>
              <Link to={path} className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <EmptyState
              icon="people"
              title="Nobody is enrolled yet"
              line="Everyone enrolled on this course is listed here, with how far each has got and when they are due."
            />
          )
        }
      />
      <p className="k-hint px-4 pt-3">
        <Term
          text={"Each change to a learner's due date, attempts or enrolment is recorded in the audit log."}
        />
      </p>
    </div>
  );
}
