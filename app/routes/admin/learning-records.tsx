import { asc, eq } from "drizzle-orm";
import { Form, Link, useLocation } from "react-router";
import { EmptyState } from "~/components/empty-state";
import { KIcon } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  SelectTable,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { Popup, PopupActions } from "~/components/popup";
import { ScrollBox, wideTable as t } from "~/components/report-view";
import { filtersFromParams, VERB_NAMES } from "~/config/xapi-records";
import { courses } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, selectionRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort } from "~/lib/list-sort";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { listRecords, questionResults } from "~/server/xapi/admin.server";
import type { Route } from "./+types/learning-records";

type Loaded = Awaited<ReturnType<typeof loader>>;
type RecordEntry = Loaded["rows"][number];

const countLine = (l: Loaded) => `${l.total.toLocaleString("en-GB")} ${l.total === 1 ? "record" : "records"}`;

/** The downloads of the records as they are filtered: the page's main actions, in the top bar. */
function Downloads() {
  const exportQ = new URLSearchParams(withoutSelection(useLocation().search));
  exportQ.delete("page");
  return (
    <>
      <a href={`/admin/learning-records/file?format=csv&${exportQ}`} className="k-btn k-btn-alt" download>
        <KIcon name="download" size={16} />
        Download as a spreadsheet
      </a>
      <a href={`/admin/learning-records/file?format=json&${exportQ}`} className="k-btn k-btn-alt" download>
        Download for AI (JSON)
      </a>
    </>
  );
}

/** The record chosen in the list: everything recorded about it, with the statement itself. */
function RecordPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const r = d.rows.find((x) => x.id === oneChosen(location.search));
  if (!r)
    return (
      <PanelBody>
        <PanelNone>
          Choose a record to see it in full. Other learning tools send records to this site at{" "}
          <code className="break-all">{d.endpoint}</code>, with a connection made under Learning record
          connections.
        </PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody>
      <PanelHead title={r.verb} sub={when(r.stored)} />
      <PanelFacts
        facts={[
          { name: "Who", value: r.person },
          { name: "What happened", value: r.verb },
          { name: "To what", value: <span className="break-all">{r.object}</span> },
          { name: "Result", value: r.result || <span className="k-dim">None recorded</span> },
          { name: "From", value: r.source },
          { name: "Stored", value: when(r.stored) },
        ]}
      />
      {d.statement && (
        <details className="k-sp-more" data-statement="">
          <summary>
            <KIcon name="chev" size={16} />
            The statement as it was recorded
          </summary>
          <pre className="mx-3 overflow-x-auto rounded-lg bg-(--tile) p-3 text-xs leading-relaxed">
            {JSON.stringify(d.statement, null, 2)}
          </pre>
        </details>
      )}
    </PanelBody>
  );
}

// The top bar carries the page's name, how many records match and the downloads; the right panel shows the record
// chosen.
export const handle: FrameHandle<Loaded> = {
  title: "Learning records",
  guides: ["ADM-RPT-EX-01"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    actions: () => <Downloads />,
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Record",
            path: "/admin/learning-records",
            search: at.search,
            content: <RecordPanel d={l} />,
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Learning records | Administration" }];
}

/** The loader reads the chosen record's statement, so choosing another record fetches the page again. */
export const shouldRevalidate = selectionRevalidate;

const PAGE = 50;

/** Statements in the site's record store, and how questions were answered (decision 0016). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, sessionId } = await requireStaff(services, request, "reports.view");
  await recordAccess(services, actor, "access.list", "Learning records", { what: "learning-records" });
  const params = new URL(request.url).searchParams;
  // The person searched for is sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const filters = {
    ...filtersFromParams(params),
    person: await searchWords(services.secret, sessionId, request, "person"),
  };
  const page = Math.max(0, Number(params.get("page") ?? 0) || 0);
  // The record store keeps its records newest first; the list can be turned round to oldest first.
  const sort = listSort(params.get("sort"), ["when"], { by: "when", down: true });
  const [records, questions, courseList] = await Promise.all([
    listRecords(services.db, services.baseURL, filters, PAGE, page * PAGE, !sort.down),
    questionResults(services.db, filters),
    services.db
      .select({ id: courses.id, title: courses.title })
      .from(courses)
      .where(eq(courses.isTemplate, false))
      .orderBy(asc(courses.title)),
  ]);
  // A course's records all sit under its own activity address, so choosing a course matches them all.
  const prefix = new URL("/xapi/activity/", services.baseURL).href;
  const courseChoices = courseList.map((c) => ({ value: `${prefix}${c.id}`, label: c.title }));
  // Only the record chosen carries its statement, for the panel.
  const one = oneChosen(params);
  return {
    filters,
    page,
    sort,
    total: records.total,
    rows: records.rows.map(({ statement: _s, ...r }) => ({ ...r, name: r.verb })),
    statement: records.rows.find((r) => r.id === one)?.statement ?? null,
    questions,
    endpoint: new URL("/xapi/", services.baseURL).href,
    courseChoices,
  };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });

export default function LearningRecords({ loaderData: d }: Route.ComponentProps) {
  const { filters, page, total, rows, questions, courseChoices } = d;
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search));
  // An activity from another tool, reached from a link, stays chosen.
  const other = filters.activity && !courseChoices.some((c) => c.value === filters.activity);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const link = (p: number) =>
    `/admin/learning-records${withoutSelection(location.search, { page: String(p) })}`;
  const oldest = !d.sort.down;
  // From, To and previews sit behind "Filters"; it says how many are in use.
  const extra = [filters.from, filters.to, filters.previews].filter(Boolean).length;
  const filtered = extra > 0 || Boolean(filters.person || filters.activity || filters.verb);
  const columns: ListColumn<RecordEntry>[] = [
    { header: "What happened", main: true, cell: () => null },
    { header: "Who", cell: (r) => <span className="wrap-anywhere">{r.person}</span> },
    { header: "To what", cell: (r) => <span className="break-all">{r.object}</span> },
    { header: "Result", wide: true, cell: (r) => r.result },
    { header: "From", wide: true, cell: (r) => r.source },
    { header: "When", sort: "when", num: true, cell: (r) => when(r.stored) },
  ];
  const newer = oldest ? page + 1 < pages : page > 0;
  const older = oldest ? page > 0 : page + 1 < pages;
  const newerTo = link(oldest ? page + 1 : page - 1);
  const olderTo = link(oldest ? page - 1 : page + 1);
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name, its count and the downloads are here instead. */}
        <div className="k-phead">
          <h1>Learning records</h1>
          <p className="k-lead">{countLine(d)}</p>
          <div className="k-pacts">
            <Downloads />
          </div>
        </div>
      </div>
      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Choose which records to show"
        className="k-ltools"
        preventScrollReset
      >
        {oldest && <input type="hidden" name="sort" value="when" />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Person</span>
          <input name="person" type="search" defaultValue={filters.person} placeholder="Name or email" />
        </label>
        <label className="flex items-center gap-2">
          <span className="sr-only">Course</span>
          <select name="activity" defaultValue={filters.activity} className="k-select w-auto max-w-56">
            <option value="">Any course or activity</option>
            {courseChoices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
            {other && <option value={filters.activity}>{filters.activity}</option>}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="sr-only">What happened</span>
          <select name="verb" defaultValue={filters.verb} className="k-select w-auto max-w-48">
            <option value="">Anything</option>
            {Object.entries(VERB_NAMES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Popup
          label={
            <>
              <KIcon name="filter" size={16} className="mr-2" />
              Filters{extra ? ` (${extra})` : ""}
            </>
          }
          openerClassName="k-chip"
          title="Filter the records"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1">
              <span className="k-label">From</span>
              <input type="date" name="from" defaultValue={filters.from} className="k-field" />
            </label>
            <label className="grid gap-1">
              <span className="k-label">To</span>
              <input type="date" name="to" defaultValue={filters.to} className="k-field" />
            </label>
            <label className="flex min-h-10 items-center gap-2 sm:col-span-2">
              <input type="checkbox" name="previews" defaultChecked={filters.previews} className="k-check" />
              Include previews and test runs
            </label>
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri">
              Show
            </button>
          </PopupActions>
        </Popup>
        <button type="submit" className="k-btn k-btn-alt">
          Show
        </button>
      </Form>

      <SelectTable
        caption={`Learning records, ${oldest ? "oldest" : "newest"} first`}
        one="record"
        rows={rows}
        total={rows.length}
        columns={columns}
        sort={d.sort}
        pick={false}
        second={(r) => `${r.person} · ${r.object} · ${when(r.stored)}`}
        empty={
          filtered ? (
            <>
              <span>No records match.</span>
              <Link to="/admin/learning-records" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <EmptyState
              icon="audit"
              title="No learning records yet"
              line="When another learning tool with a connection sends this site what someone did, each record is listed here."
              action={{ label: "Make a connection", to: "/admin/xapi-connections" }}
            />
          )
        }
        footer={
          pages > 1 ? (
            <nav aria-label="Pages of records" className="k-pager">
              <p>
                Page {page + 1} of {pages}
              </p>
              <div className="k-pages">
                {newer ? <Link to={newerTo}>Newer</Link> : <span aria-disabled="true">Newer</span>}
                {older ? <Link to={olderTo}>Older</Link> : <span aria-disabled="true">Older</span>}
              </div>
            </nav>
          ) : undefined
        }
      />

      <section aria-labelledby="q-h" className="mt-6">
        <h2 id="q-h" className="k-sp-cap px-4">
          How questions were answered
        </h2>
        {questions.length === 0 ? (
          <p className="k-lnone">No answered questions recorded yet for these filters.</p>
        ) : (
          <ScrollBox label="Questions table" className="mt-1">
            <table className={t.table}>
              <caption className="sr-only">Questions, hardest first</caption>
              <thead>
                <tr>
                  {["Question", "Answers", "People", "Right"].map((h) => (
                    <th key={h} scope="col" className={t.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {questions.map((q) => (
                  <tr key={q.question} className={t.tr}>
                    <td className={t.td}>{q.text}</td>
                    <td className={t.td}>{q.answers}</td>
                    <td className={t.td}>{q.people}</td>
                    <td className={t.td}>{q.percentRight}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
        )}
      </section>
    </div>
  );
}
