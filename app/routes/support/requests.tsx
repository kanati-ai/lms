import { data, Form, Link, useLocation } from "react-router";
import { EmptyState } from "~/components/empty-state";
import { KIcon } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  PanelText,
  SelectTable,
  ShowLinks,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { canAnswerAny } from "~/server/help-access.server";
import { requestsToAnswer } from "~/server/help-requests.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/requests";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Request = Loaded["list"][number];

const STATUSES = ["new", "answered", "closed"] as const;
const STATUS_WORDS = { new: "New", answered: "Answered", closed: "Closed" } as const;

/** The request chosen in the list: the question in full, where it was asked from, and the way to answer it. */
function RequestPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const r = d.list.find((x) => x.id === oneChosen(location.search));
  if (!r)
    return (
      <PanelBody>
        <PanelNone>Choose a request to read it here.</PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody
      foot={
        <Link to={`${d.base}/${r.id}`} className="k-btn k-btn-pri">
          {d.status === "new" ? "Open and answer" : "Open"}
        </Link>
      }
    >
      <PanelHead title={r.name} sub={r.email} />
      <PanelFacts
        facts={[
          { name: "Asked from", value: r.place || <span className="k-dim">Not known</span> },
          { name: "Asked", value: when(r.createdAt) },
          { name: "Last change", value: when(r.updatedAt) },
          { name: "Status", value: STATUS_WORDS[d.status] },
        ]}
      />
      <h4 className="k-sp-cap">Their question</h4>
      <PanelText>{r.asked || <span className="k-dim">No words given</span>}</PanelText>
    </PanelBody>
  );
}

// The top bar names the page; the right panel shows the request chosen in the list.
export const handle: FrameHandle<Loaded> = {
  title: "Help requests",
  guides: ["ADM-HLP-HT-02"],
  frame: {
    title: "heading",
    sub: () => "Questions people asked from the site",
    panel: (l, at) =>
      l
        ? onePanel({ label: "Request", path: l.base, search: at.search, content: <RequestPanel d={l} /> })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Help requests" }];
}

/** Choosing a request reads it from the list already loaded: the list is not fetched again. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["name", "place", "updated"] as const;

/** Help requests to answer, for administrators and (when chosen) group leads. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (!(await canAnswerAny(services.db, user, services.siteName)))
    throw data("Only people who answer help requests can open this page.", { status: 403 });
  const url = new URL(request.url);
  const want = url.searchParams.get("show");
  const status = (STATUSES as readonly string[]).includes(want ?? "")
    ? (want as (typeof STATUSES)[number])
    : "new";
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const q = (await searchWords(services.secret, user.sessionId ?? "", request)).trim();
  const sort = listSort(url.searchParams.get("sort"), SORTS, { by: "updated", down: true });
  // The same page sits in administration and, for group leads, beside their group's pages.
  const base = url.pathname.startsWith("/admin") ? "/admin/help-requests" : "/help-requests";
  const all = await requestsToAnswer(services.db, user, status, services.siteName);
  const words = q.toLowerCase();
  const found = words
    ? all.filter((r) => `${r.name} ${r.email} ${r.place ?? ""} ${r.asked}`.toLowerCase().includes(words))
    : all;
  // The empty list offers the way to set up how people ask for help, to those who can change it.
  const settings = await loadSettings(services.db, services.siteName);
  const canSetUp = userTypeOf(user.role, settings.userTypes.custom).permissions.includes("settings.manage");
  return {
    base,
    status,
    q,
    sort,
    canSetUp,
    list: sortRows(found, sort, {
      name: (r) => r.name,
      place: (r) => r.place,
      updated: (r) => r.updatedAt,
    }),
  };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });

export default function Requests({ loaderData: d }: Route.ComponentProps) {
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search));
  const columns: ListColumn<Request>[] = [
    { header: "Name", main: true, sort: "name", cell: () => null },
    {
      header: "Question",
      cell: (r) => <span className="line-clamp-2">{r.question}</span>,
    },
    {
      header: "Asked from",
      sort: "place",
      wide: true,
      cell: (r) => r.place || <span className="k-dim">–</span>,
    },
    { header: "Last change", sort: "updated", num: true, cell: (r) => when(r.updatedAt) },
  ];
  const sortValue = sortParam(d.sort);
  const showLink = (s: (typeof STATUSES)[number]) =>
    `${d.base}${withoutSelection(location.search, { show: s === "new" ? "" : s })}`;
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name is here instead. */}
        <div className="k-phead">
          <h1>Help requests</h1>
        </div>
      </div>
      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Find help requests"
        className="k-ltools"
        preventScrollReset
      >
        {d.status !== "new" && <input type="hidden" name="show" value={d.status} />}
        {sortValue !== "-updated" && <input type="hidden" name="sort" value={sortValue} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search names, places and questions</span>
          <input name="q" type="search" defaultValue={d.q} placeholder="Search requests" />
        </label>
        <ShowLinks
          label="Help request views"
          options={STATUSES.map((s) => ({
            label: STATUS_WORDS[s],
            to: showLink(s),
            current: s === d.status,
          }))}
        />
      </Form>
      <SelectTable
        caption={`${STATUS_WORDS[d.status]} help requests`}
        one="request"
        rows={d.list}
        total={d.list.length}
        columns={columns}
        sort={d.sort}
        pick={false}
        second={(r) => `${r.place ? `${r.place} · ` : ""}${when(r.updatedAt)}`}
        empty={
          d.q ? (
            <>
              <span>No requests match.</span>
              <Link
                to={`${d.base}${d.status === "new" ? "" : `?show=${d.status}`}`}
                className="k-btn k-btn-alt k-btn-sm"
              >
                Clear the filters
              </Link>
            </>
          ) : d.status === "new" ? (
            <EmptyState
              icon="messages"
              title="No help requests waiting"
              line="When someone presses Need help? in a course, their question lands here for you to answer."
              action={d.canSetUp ? { label: "Set up how people ask", to: "/admin/help" } : undefined}
            />
          ) : d.status === "answered" ? (
            <EmptyState
              icon="check"
              title="Nothing waiting to be closed"
              line="Requests that have had an answer wait here until they are closed."
              action={{ label: "See new requests", to: d.base }}
            />
          ) : (
            <EmptyState
              icon="clock"
              title="No closed requests yet"
              line="Requests that are finished with are kept here, so you can look back at what was asked and answered."
              action={{ label: "See new requests", to: d.base }}
            />
          )
        }
      />
    </div>
  );
}
