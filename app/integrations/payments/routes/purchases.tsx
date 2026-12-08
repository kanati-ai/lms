import { Form, Link, useLocation } from "react-router";
import { KIcon, Tag } from "~/components/kanati";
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
import { menuPermission } from "~/config/admin-menu";
import { requireIntegrations } from "~/integrations/guard.server";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { requireStaff } from "~/server/admin.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { filtersFrom, listPurchases, purchasedCourses, totals } from "../list.server";
import { keyMode } from "../secrets.server";
import { STATE_LABELS } from "../types";
import type { Route } from "./+types/purchases";

/**
 * Reports, Purchases (decision 42): every course bought on the site, for people who can see purchases, with filters,
 * totals for the filter and a spreadsheet download. Refunds are made in Stripe; the list follows what Stripe says.
 * It is a list on the list pattern (docs/features/next-gen-look.md, "The list pages"): choosing a purchase shows it
 * in full in the panel beside the list.
 */

type Loaded = Awaited<ReturnType<typeof loader>>;

const totalsLine = (l: Loaded) =>
  `${l.totals.count === 1 ? "1 purchase" : `${l.totals.count} purchases`} · ${l.totals.paid} paid · ${l.totals.refunded} refunded`;

/** The spreadsheet of the purchases as they are filtered: the page's action, in the top bar. */
function Download() {
  const location = useLocation();
  const query = withoutSelection(location.search);
  return (
    <a href={`/admin/purchases/file${query}`} className="k-btn k-btn-alt" download>
      <KIcon name="download" size={16} />
      Download as a spreadsheet
    </a>
  );
}

export const handle: FrameHandle<Loaded> = {
  title: "Purchases",
  guides: ["ADM-INT-EX-01"],
  frame: {
    title: "heading",
    sub: (l) => (l ? totalsLine(l) : null),
    actions: () => <Download />,
    trail: () => ({ above: [{ label: "Reports", to: "/admin/reports" }] }),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Purchase",
            path: "/admin/purchases",
            search: at.search,
            content: <PurchasePanel l={l} />,
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Purchases | Administration" }];
}

/** Choosing a purchase never fetches the list again: the panel reads it from the rows already here. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["when", "person", "course", "state"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { sessionId } = await requireStaff(services, request, menuPermission("/admin/purchases"));
  const params = new URL(request.url).searchParams;
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const filters = {
    ...filtersFrom(params),
    person: await searchWords(services.secret, sessionId, request, "person"),
  };
  const sort = listSort(params.get("sort"), SORTS, { by: "when", down: true });
  const rows = (await listPurchases(services.db, filters)).map((r) => ({
    ...r,
    name: r.name || r.email || "Not yet known",
  }));
  return {
    filters,
    sort,
    rows: sortRows(rows, sort, {
      when: (r) => r.at,
      person: (r) => r.name,
      course: (r) => r.course,
      state: (r) => r.stateLabel,
    }),
    totals: await totals(services.db, filters),
    courses: await purchasedCourses(services.db),
    testMode: (await keyMode(services.db, services.secret)) === "test",
    now: new Date().toISOString(),
  };
}

const when = (iso: string, now: Date) => {
  const d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
  if (day(d) === day(now)) return `Today ${time}`;
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return `Yesterday ${time}`;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });
};

type Row = Loaded["rows"][number];

/** A purchase's state as a status mark: red only for a payment that failed. */
function StateMark({ r }: { r: Row }) {
  const tone =
    r.state === "paid"
      ? "ok"
      : r.state === "failed"
        ? "bad"
        : r.state === "disputed"
          ? "warn"
          : r.state === "started" || r.state === "waiting"
            ? "accent"
            : "plain";
  return <Tag tone={tone}>{r.stateLabel}</Tag>;
}

/** The purchase chosen in the list, in full, with the way to it in Stripe and to the buyer's page. */
function PurchasePanel({ l }: { l: Loaded }) {
  const location = useLocation();
  const id = oneChosen(location.search);
  const r = l.rows.find((x) => x.id === id);
  if (!r)
    return (
      <PanelBody>
        <PanelNone>Choose a purchase to see it here.</PanelNone>
      </PanelBody>
    );
  const now = new Date(l.now);
  return (
    <PanelBody
      foot={
        r.stripeLink || r.userId ? (
          <>
            {r.stripeLink && (
              <a href={r.stripeLink} target="_blank" rel="noreferrer" className="k-btn k-btn-pri">
                View in Stripe
                <span className="sr-only">
                  : {r.course}, {r.name} (opens in a new tab)
                </span>
              </a>
            )}
            {r.userId && (
              <Link to={`/admin/people/${r.userId}`} className="k-btn k-btn-alt">
                Their page<span className="sr-only">: {r.name}</span>
              </Link>
            )}
          </>
        ) : undefined
      }
    >
      <section aria-label={`Purchase of ${r.course} by ${r.name}`} data-purchase-panel={r.id}>
        <PanelHead title={r.name} sub={r.email && r.email !== r.name ? r.email : undefined} />
        <PanelFacts
          facts={[
            { name: "Course", value: r.course },
            { name: "Amount", value: r.amount },
            { name: "State", value: <StateMark r={r} /> },
            ...(r.note ? [{ name: "Note", value: r.note }] : []),
            { name: "When", value: when(r.at, now) },
            ...(r.testMode ? [{ name: "Mode", value: "Test: no real money was taken" }] : []),
          ]}
        />
      </section>
    </PanelBody>
  );
}

export default function Purchases({ loaderData: d }: Route.ComponentProps) {
  const now = new Date(d.now);
  const f = d.filters;
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search) || null);
  // The other filters sit behind "Filters"; it says how many are in use.
  const extra = [f.courseId, f.state, f.from, f.to].filter(Boolean).length;
  const filtered = extra > 0 || Boolean(f.person || f.needs);
  const kept = sortParam(d.sort) === "-when" ? "" : sortParam(d.sort);
  const columns: ListColumn<Row>[] = [
    {
      header: "Person",
      main: true,
      sort: "person",
      cell: () => null,
      after: (r) => (r.email && r.email !== r.name ? <span className="k-em2 block">{r.email}</span> : null),
    },
    { header: "When", sort: "when", num: true, cell: (r) => when(r.at, now) },
    { header: "Course", sort: "course", cell: (r) => r.course },
    { header: "Amount", num: true, wide: true, cell: (r) => r.amount },
    {
      header: "State",
      sort: "state",
      keep: true,
      cell: (r) => (
        <>
          <StateMark r={r} />
          {r.note && <span className="k-em2 block">{r.note}</span>}
        </>
      ),
    },
  ];

  return (
    <div className="k-page k-lp" data-purchases="">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name, its totals and its download are here instead. */}
        <div className="k-phead">
          <h1>Purchases</h1>
          <div className="k-pacts">
            <Download />
          </div>
        </div>
        <p className="font-semibold" data-purchase-totals="">
          {totalsLine(d)}
        </p>
        <p className="k-cs max-w-[75ch]">
          {d.testMode && (
            <span className="k-tag k-tag-warn mr-2" data-test-mode="">
              Test mode: no real money is taken
            </span>
          )}
          Every course bought on this site. Refunds are made in Stripe: a full refund ends the buyer's access,
          and is shown here once Stripe tells the site.
        </p>
        {f.needs === "refund" && (
          <p className="k-note">
            Showing the payments that need refunding in Stripe.{" "}
            <Link to="/admin/purchases">Show every purchase</Link>
          </p>
        )}
      </div>

      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Filter the purchases"
        className="k-ltools"
        preventScrollReset
      >
        <input type="hidden" name="key" value="person" />
        {f.needs && <input type="hidden" name="needs" value={f.needs} />}
        {kept && <input type="hidden" name="sort" value={kept} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Person: name or email</span>
          <input
            id="f-person"
            name="person"
            type="search"
            defaultValue={f.person}
            placeholder="Search people"
          />
        </label>
        <Popup
          label={
            <>
              <KIcon name="filter" size={16} className="mr-2" />
              Filters{extra ? ` (${extra})` : ""}
            </>
          }
          openerClassName="k-chip"
          title="Filter the purchases"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="f-course" className="k-label">
                Course
              </label>
              <select id="f-course" name="course" defaultValue={f.courseId} className="k-select">
                <option value="">Any course</option>
                {d.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="f-state" className="k-label">
                State
              </label>
              <select id="f-state" name="state" defaultValue={f.state} className="k-select">
                <option value="">Any state</option>
                {Object.entries(STATE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="f-from" className="k-label">
                From
              </label>
              <input id="f-from" name="from" type="date" defaultValue={f.from} className="k-field" />
            </div>
            <div className="space-y-1">
              <label htmlFor="f-to" className="k-label">
                To
              </label>
              <input id="f-to" name="to" type="date" defaultValue={f.to} className="k-field" />
            </div>
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri">
              Show
            </button>
          </PopupActions>
        </Popup>
      </Form>

      <SelectTable
        caption={`Purchases: ${d.rows.length} found`}
        one="purchase"
        rows={d.rows}
        total={d.rows.length}
        columns={columns}
        sort={d.sort}
        pick={false}
        second={(r) => `${r.course} · ${when(r.at, now)}`}
        empty={
          <>
            <span>{filtered ? "No purchases match." : "No purchases yet."}</span>
            {filtered && (
              <Link to="/admin/purchases" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            )}
          </>
        }
      />
    </div>
  );
}
