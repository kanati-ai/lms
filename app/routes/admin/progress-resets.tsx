import { Form, Link, useLocation } from "react-router";
import { Pill } from "~/components/admin-list";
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
  ShowLinks,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { Popup, PopupActions } from "~/components/popup";
import { Term } from "~/components/term";
import { menuPermission } from "~/config/admin-menu";
import { RESET_KINDS, RESET_PERIODS } from "~/config/resets";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { listResets, resetFiltersFrom } from "~/server/resets.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/progress-resets";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Reset = Loaded["rows"][number];

const countLine = (l: Loaded) =>
  `${l.rows.length.toLocaleString("en-GB")} ${l.rows.length === 1 ? "reset or extra attempt" : "resets and extra attempts"}`;

/** The spreadsheet of the list as it is filtered: the page's main action, in the top bar. */
function DownloadAction() {
  const location = useLocation();
  return (
    <a
      href={`/admin/progress-resets/file${withoutSelection(location.search)}`}
      className="k-btn k-btn-alt"
      download
    >
      <KIcon name="download" size={16} />
      Download spreadsheet
    </a>
  );
}

/** Where the earlier record of a reset, or the attempts of an extra attempt, are kept: on the person's page. */
const recordTo = (r: Reset) =>
  `/admin/people/${r.userId}?tab=${r.kind === "reset" ? "record" : "performance"}`;

/** The reset or extra attempt chosen in the list, in full, with the way to the earlier record or attempts. */
function ResetPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const r = d.rows.find((x) => x.id === oneChosen(location.search));
  if (!r)
    return (
      <PanelBody>
        <PanelNone>Choose an entry to see it in full.</PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody
      foot={
        r.userId ? (
          <Link to={recordTo(r)} className="k-btn k-btn-pri">
            {r.kind === "reset" ? "Earlier record" : "Attempts"}
            <span className="sr-only">
              {" "}
              for {r.person}, {r.course}
            </span>
          </Link>
        ) : undefined
      }
    >
      <PanelHead title={r.person} sub={RESET_KINDS[r.kind]} />
      <PanelFacts
        facts={[
          { name: "Course", value: r.course },
          { name: "What", value: RESET_KINDS[r.kind] },
          { name: "When", value: when(r.at) },
          { name: "By", value: r.by },
          { name: "Reason", value: r.reason || <span className="k-dim">None given</span> },
        ]}
      />
      <p className="k-sp-note">
        {r.kind === "reset"
          ? "The earlier record is kept, on the person's page under Record."
          : "Every attempt is kept, on the person's page under Performance."}
      </p>
    </PanelBody>
  );
}

// The top bar carries the page's name, how many entries match and the download; the right panel shows the entry
// chosen.
export const handle: FrameHandle<Loaded> = {
  title: "Progress resets",
  guides: ["ADM-PEO-HT-13"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    actions: () => <DownloadAction />,
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Reset or extra attempt",
            path: "/admin/progress-resets",
            search: at.search,
            content: <ResetPanel d={l} />,
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Progress resets | Administration" }];
}

/** Choosing an entry reads it from the list already loaded: the list is not fetched again. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["person", "when", "course", "kind", "by"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, sessionId } = await requireStaff(
    services,
    request,
    menuPermission("/admin/progress-resets"),
  );
  await recordAccess(services, actor, "access.list", "Progress resets", { what: "progress-resets" });
  const url = new URL(request.url);
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const filters = {
    ...resetFiltersFrom(url.searchParams),
    q: await searchWords(services.secret, sessionId, request),
  };
  const sort = listSort(url.searchParams.get("sort"), SORTS, { by: "when", down: true });
  const rows = await listResets(services.db, filters);
  return {
    filters,
    sort,
    rows: sortRows(rows, sort, {
      person: (r) => r.person,
      when: (r) => r.at,
      course: (r) => r.course,
      kind: (r) => RESET_KINDS[r.kind],
      by: (r) => r.by,
    }),
  };
}

const PERIOD_LABELS: Record<number, string> = {
  30: "Last 30 days",
  90: "Last 90 days",
  365: "Last 12 months",
  0: "All time",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });

export default function ProgressResets({ loaderData: d }: Route.ComponentProps) {
  const { filters } = d;
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search));
  const rows = d.rows.map((r) => ({ ...r, name: r.person }));
  const columns: ListColumn<Reset & { name: string }>[] = [
    { header: "Person", main: true, sort: "person", cell: () => null },
    { header: "When", sort: "when", num: true, cell: (r) => when(r.at) },
    { header: "Course", sort: "course", wide: true, cell: (r) => r.course },
    {
      header: "What",
      sort: "kind",
      keep: true,
      cell: (r) => <Pill tone={r.kind === "reset" ? "blue" : "amber"}>{RESET_KINDS[r.kind]}</Pill>,
    },
    { header: "By", sort: "by", wide: true, cell: (r) => r.by },
    { header: "Reason", cell: (r) => r.reason || <span className="k-dim">None given</span> },
  ];
  const sortValue = sortParam(d.sort);
  // What a link in the tools row keeps: the search, the period and the order.
  const kindLink = (kind: string) => `/admin/progress-resets${withoutSelection(location.search, { kind })}`;
  const extra = filters.days !== 90 ? 1 : 0;
  const filtered = Boolean(filters.q || filters.kind) || extra > 0;
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name, its count and the download are here instead. */}
        <div className="k-phead">
          <h1>Progress resets</h1>
          <p className="k-lead">{countLine(d)}</p>
          <div className="k-pacts">
            <DownloadAction />
          </div>
        </div>
      </div>
      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Filter the list"
        className="k-ltools"
        preventScrollReset
      >
        {filters.kind && <input type="hidden" name="kind" value={filters.kind} />}
        {sortValue !== "-when" && <input type="hidden" name="sort" value={sortValue} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">
            <Term text={"Search people or courses"} />
          </span>
          <input name="q" type="search" defaultValue={filters.q} placeholder="Search people or courses" />
        </label>
        <ShowLinks
          options={[
            { label: "All", to: kindLink(""), current: !filters.kind },
            ...Object.entries(RESET_KINDS).map(([k, label]) => ({
              label,
              to: kindLink(k),
              current: filters.kind === k,
            })),
          ]}
        />
        <Popup
          label={
            <>
              <KIcon name="filter" size={16} className="mr-2" />
              Filters{extra ? ` (${extra})` : ""}
            </>
          }
          openerClassName="k-chip"
          title="Filter the list"
        >
          <div className="space-y-1">
            <label htmlFor="filter-days" className="k-label">
              When
            </label>
            <select id="filter-days" name="days" defaultValue={String(filters.days)} className="k-select">
              {RESET_PERIODS.map((n) => (
                <option key={n} value={n}>
                  {PERIOD_LABELS[n]}
                </option>
              ))}
            </select>
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri">
              Show
            </button>
          </PopupActions>
        </Popup>
      </Form>
      <SelectTable
        caption="Progress resets and extra attempts, newest first"
        one="entry"
        rows={rows}
        total={rows.length}
        columns={columns}
        sort={d.sort}
        pick={false}
        second={(r) => `${r.course} · ${when(r.at)}`}
        empty={
          filtered ? (
            <>
              <span>No progress resets or extra attempts match.</span>
              <Link to="/admin/progress-resets" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <EmptyState
              icon="clock"
              title="No progress resets or extra attempts yet"
              line="Each time someone's progress is reset or they are given an extra attempt, from their page or a course's Learners page, it is listed here."
              action={{ label: "Go to People", to: "/admin/people" }}
            />
          )
        }
      />
    </div>
  );
}
