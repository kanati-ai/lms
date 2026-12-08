import "~/review.css";
import { Form, Link, useLocation } from "react-router";
import { EmptyState } from "~/components/empty-state";
import { KIcon, Tag } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  SelectTable,
  ShowLinks,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { questionsPath } from "~/config/review-stage";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { requireStaff } from "~/server/admin.server";
import { questionsWaiting, reviewList } from "~/server/reviews.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/reviews";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Round = Loaded["rows"][number];

const countLine = (l: Loaded) => `${l.counts.mine} waiting for you · ${l.counts.open} in review`;

const TABS = ["mine", "all", "finished"] as const;
type Tab = (typeof TABS)[number];

/** The round chosen in the list: who sent it and when, the date, each reviewer's decision and the way in. */
function RoundPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const r = d.rows.find((x) => x.id === oneChosen(location.search));
  if (!r)
    return (
      <PanelBody>
        <PanelNone>Choose a round to see who is reviewing it and how it stands.</PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody
      foot={
        <Link to={r.questions?.link ?? `/admin/courses/${r.courseId}/review`} className="k-btn k-btn-pri">
          {r.questions ? "Answer the questions" : "Open the review"}
        </Link>
      }
    >
      <PanelHead title={r.title} sub={`Round ${r.number}`} />
      <PanelFacts
        facts={[
          { name: "Sent by", value: r.sender || "Someone" },
          { name: "Sent on", value: date(r.sentAt) },
          r.closed
            ? { name: "Outcome", value: outcomeText[r.outcome ?? ""] ?? "" }
            : { name: "Review by", value: <Due r={r} /> },
          { name: "Open comments", value: <Comments n={r.openComments} /> },
        ]}
      />
      <h4 className="k-sp-cap">Reviewers</h4>
      <ul className="k-sp-rows">
        {r.reviewers.map((x) => {
          const [text, tone] = decisionTag(x.decision);
          return (
            <li key={x.userId}>
              <div className="min-w-0">{x.name || "Someone no longer on the site"}</div>
              <Tag tone={tone}>{text}</Tag>
            </li>
          );
        })}
      </ul>
    </PanelBody>
  );
}

// The top bar carries the page's name and what is waiting; the right panel shows the round chosen.
export const handle: FrameHandle<Loaded> = {
  title: "Reviews",
  guides: ["REV-REV-HT-01", "REV-REV-HT-02"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Review round",
            path: "/admin/reviews",
            search: at.search,
            content: <RoundPanel d={l} />,
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Reviews | Administration" }];
}

/** Choosing a round reads it from the list already loaded: the list is not fetched again. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["course", "round", "due", "comments"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user, sessionId } = await requireStaff(services, request, ["courses.review", "courses.manage"]);
  const url = new URL(request.url);
  const want = url.searchParams.get("tab") ?? "";
  const tab: Tab = (TABS as readonly string[]).includes(want) ? (want as Tab) : "mine";
  // The words can be a person's name, so they are sealed in the address for this sign-in (ASVS 8.3.1).
  const q = (await searchWords(services.secret, sessionId, request)).trim();
  // Open rounds are in order of the date to review by, soonest first; finished ones newest first.
  const sort = listSort(
    url.searchParams.get("sort"),
    SORTS,
    tab === "finished" ? { by: "due", down: true } : { by: "due", down: false },
  );
  const rows = await reviewList(services.db);
  // A reviewer sees only the rounds they were asked to review (security review M1).
  const visible = user.permissions.includes("courses.manage")
    ? rows
    : rows.filter((r) => r.reviewers.some((x) => x.userId === user.id));
  // Whether an open round is past its review-by date is worked out here, so the page says the same wherever it is drawn.
  const now = Date.now();
  // The designer's questions about this person's comments, still to answer: shown on the course's latest round.
  const asked = await questionsWaiting(services.db, user.id);
  const latest = new Map<string, number>();
  for (const r of visible) latest.set(r.courseId, Math.max(latest.get(r.courseId) ?? 0, r.number));
  const all = visible.map((r) => {
    const q = latest.get(r.courseId) === r.number ? asked.find((a) => a.courseId === r.courseId) : undefined;
    return {
      ...r,
      name: r.title,
      late: !r.closed && new Date(r.dueAt).getTime() < now,
      questions: q ? { n: q.questions, link: questionsPath(r.courseId, q.commentId) } : null,
    };
  });
  const mine = all.filter(
    (r) => r.questions || (!r.closed && r.reviewers.some((x) => x.userId === user.id && !x.decision)),
  );
  const open = all.filter((r) => !r.closed);
  const shown = tab === "all" ? open : tab === "finished" ? all.filter((r) => r.closed) : mine;
  const words = q.toLowerCase();
  const found = words
    ? shown.filter((r) =>
        `${r.title} ${r.sender} ${r.reviewers.map((x) => x.name).join(" ")}`.toLowerCase().includes(words),
      )
    : shown;
  return {
    me: user.id,
    tab,
    q,
    sort,
    counts: { mine: mine.length, open: open.length },
    rows: sortRows(found, sort, {
      course: (r) => r.title,
      round: (r) => r.number,
      due: (r) => (r.closed ? r.sentAt : r.dueAt),
      comments: (r) => r.openComments,
    }),
  };
}

const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });
const decisionTag = (d: string | null) =>
  d === "approve"
    ? (["Approved", "ok"] as const)
    : d === "changes"
      ? (["Changes asked", "warn"] as const)
      : (["Not decided", "plain"] as const);
const outcomeText: Record<string, string> = {
  approved: "Approved",
  changes: "Changes asked for",
  withdrawn: "Taken out of review",
};

/** The date to review by; past it, red, and it says so. */
function Due({ r }: { r: Round }) {
  return r.late ? (
    <span className="rv-late" data-overdue="">
      Overdue: {date(r.dueAt)}
    </span>
  ) : (
    date(r.dueAt)
  );
}

/** Open comments: a count marked by a reviewer, with its meaning in its column heading. */
function Comments({ n }: { n: number }) {
  return n > 0 ? (
    <span className="rv-cn tabular-nums" data-open-comments={n}>
      {n}
    </span>
  ) : (
    <>0</>
  );
}

export default function Reviews({ loaderData: d }: Route.ComponentProps) {
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search));
  const finished = d.tab === "finished";
  const columns: ListColumn<Round>[] = [
    {
      header: "Course",
      main: true,
      sort: "course",
      cell: () => null,
      after: (r) => (
        <span className="k-em2 block">
          Sent by {r.sender || "someone"} on {date(r.sentAt)}
        </span>
      ),
    },
    { header: "Round", sort: "round", wide: true, num: true, cell: (r) => `Round ${r.number}` },
    {
      header: "Reviewers",
      wide: true,
      cell: (r) => (
        <span className="flex flex-col gap-1">
          {r.reviewers.map((x) => {
            const [text, tone] = decisionTag(x.decision);
            return (
              <span key={x.userId} className="flex flex-wrap items-center gap-2">
                {x.name} <Tag tone={tone}>{text}</Tag>
              </span>
            );
          })}
        </span>
      ),
    },
    {
      header: finished ? "Outcome" : "Due",
      sort: "due",
      keep: true,
      cell: (r) =>
        r.questions && !finished ? (
          <span data-questions-waiting={r.questions.n}>
            {r.questions.n === 1 ? "A question" : `${r.questions.n} questions`} to answer
          </span>
        ) : finished ? (
          (outcomeText[r.outcome ?? ""] ?? "")
        ) : (
          <Due r={r} />
        ),
    },
    { header: "Open comments", sort: "comments", num: true, cell: (r) => <Comments n={r.openComments} /> },
  ];
  const sortValue = sortParam(d.sort);
  const tabLink = (t: Tab) =>
    `/admin/reviews${withoutSelection(location.search, { tab: t === "mine" ? "" : t, sort: "" })}`;
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name and what is waiting are here instead. */}
        <div className="k-phead">
          <h1>Reviews</h1>
          <p className="k-lead">{countLine(d)}</p>
        </div>
      </div>
      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Find review rounds"
        className="k-ltools"
        preventScrollReset
      >
        {d.tab !== "mine" && <input type="hidden" name="tab" value={d.tab} />}
        {sortValue !== (finished ? "-due" : "due") && <input type="hidden" name="sort" value={sortValue} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search courses, senders and reviewers</span>
          <input name="q" type="search" defaultValue={d.q} placeholder="Search reviews" />
        </label>
        <ShowLinks
          label="Review views"
          options={[
            { label: `Waiting for me (${d.counts.mine})`, to: tabLink("mine"), current: d.tab === "mine" },
            { label: `All in review (${d.counts.open})`, to: tabLink("all"), current: d.tab === "all" },
            { label: "Finished", to: tabLink("finished"), current: finished },
          ]}
        />
      </Form>
      <SelectTable
        caption="Review rounds"
        one="round"
        rows={d.rows}
        total={d.rows.length}
        columns={columns}
        sort={d.sort}
        pick={false}
        empty={
          d.q ? (
            <>
              <span>No rounds match.</span>
              <Link
                to={`/admin/reviews${d.tab === "mine" ? "" : `?tab=${d.tab}`}`}
                className="k-btn k-btn-alt k-btn-sm"
              >
                Clear the filters
              </Link>
            </>
          ) : d.tab === "mine" ? (
            <EmptyState
              icon="check"
              title="Nothing is waiting for you"
              line="When you are asked to review a course, the round is listed here with the date to finish by, and so is a question the designer asks about your comments."
              action={{ label: "See all in review", to: "/admin/reviews?tab=all" }}
            />
          ) : d.tab === "all" ? (
            <EmptyState
              icon="courses"
              title="No courses are in review"
              line="A course is listed here while its draft is out with reviewers, from the day it is sent until the round closes."
              action={{ label: "Go to Courses", to: "/admin/courses" }}
            />
          ) : (
            <EmptyState
              icon="clock"
              title="No finished rounds yet"
              line="Rounds that have closed are kept here, so you can look back at what reviewers said."
              action={{ label: "See all in review", to: "/admin/reviews?tab=all" }}
            />
          )
        }
      />
    </div>
  );
}
