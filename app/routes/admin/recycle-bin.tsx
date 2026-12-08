import { Form, Link, useLocation, useNavigation } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { CoursesHead } from "~/components/courses-tabs";
import { IconSquare, KIcon } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  PanelText,
  SelectTable,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { AskFirst } from "~/components/popup";
import { BIN_DAYS } from "~/config/recycle-bin";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { requireStaff } from "~/server/admin.server";
import { type BinKind, deleteForGood, listBin, restoreFromBin } from "~/server/recycle-bin.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/recycle-bin";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Row = Loaded["rows"][number];

const KIND: Record<BinKind, string> = { course: "Course", template: "Template", bank: "Question bank" };

const countLine = (l: Loaded) =>
  l.everything === 0
    ? "Empty"
    : `${l.everything} ${l.everything === 1 ? "item" : "items"} · each deleted for good after ${BIN_DAYS} days`;

const chosenIn = (l: Loaded, search: URLSearchParams | string) => {
  const id = oneChosen(search);
  return id ? (l.rows.find((r) => r.id === id) ?? null) : null;
};

// The top bar carries the view's name and how much is in the bin, as on the Courses area's other views; the right
// panel shows what is chosen, with Restore and Delete for good.
export const handle: FrameHandle<Loaded> = {
  title: "Recycle bin",
  guides: ["ADM-CRS-RF-03"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "In the recycle bin",
            path: "/admin/courses/bin",
            search: at.search,
            content: <BinPanel d={l} />,
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Recycle bin | Courses | Administration" }];
}

/** Choosing something changes only the address's `sel`: every row's details are already here. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["title", "kind", "deleted", "gone"] as const;
const KINDS = ["course", "template", "bank"] as const;

/**
 * The recycle bin (decision 0067, docs/features/courses.md, "The recycle bin"): courses never published, templates
 * and question banks that were deleted, each kept for 30 days with everything it had, then deleted for good.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "courses.manage");
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const sort = listSort(url.searchParams.get("sort"), SORTS, { by: "deleted", down: true });
  const all = (await listBin(services.db)).map((r) => ({ ...r, name: r.title }));
  const shown = all.filter((r) => !q || r.title.toLowerCase().includes(q));
  return {
    q: url.searchParams.get("q") ?? "",
    sort,
    everything: all.length,
    rows: url.searchParams.get("sort")
      ? sortRows(shown, sort, {
          title: (r) => r.title,
          kind: (r) => KINDS.indexOf(r.kind),
          deleted: (r) => r.binnedAt,
          gone: (r) => r.goneOn,
        })
      : shown,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const want = String(form.get("kind") ?? "");
  const kind = (KINDS as readonly string[]).includes(want) ? (want as BinKind) : null;
  const id = String(form.get("id") ?? "");
  if (!kind) return { message: "That is not something the recycle bin holds.", error: true, back: "" };
  if (intent === "restore") {
    const r = await restoreFromBin(services.db, actor, kind, id);
    const back = !r.ok
      ? ""
      : kind === "bank"
        ? `/admin/courses/banks?sel=${id}`
        : `/admin/courses?${kind === "template" ? "tab=templates&" : ""}sel=${id}`;
    return { message: r.message, error: !r.ok, back };
  }
  if (intent === "delete") {
    const r = await deleteForGood(services.db, actor, kind, id);
    return { message: r.message, error: !r.ok, back: "" };
  }
  return { message: "That action is not recognised.", error: true, back: "" };
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });

/** When it will be deleted for good, and how long that leaves. */
const goneWords = (r: Row) =>
  r.daysLeft === 0
    ? `${day(r.goneOn)}, at the next hourly clean-up`
    : `${day(r.goneOn)}, in ${r.daysLeft} ${r.daysLeft === 1 ? "day" : "days"}`;

function Picture({ r, size }: { r: Row; size: number }) {
  return r.kind === "bank" ? (
    <IconSquare icon="help" colour="#4B55E8" big={size > 32} />
  ) : (
    <CourseIcon icon={r.icon} courseId={r.id} size={size} />
  );
}

/**
 * The right panel: what is chosen, when it was deleted and by whom, and when it goes for good; then Restore, which
 * puts it back where it was with everything it had, and Delete for good, which asks first.
 */
function BinPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const r = chosenIn(d, location.search);
  if (!r)
    return (
      <PanelBody>
        <PanelNone>Choose something in the bin to see it here.</PanelNone>
      </PanelBody>
    );
  const here = `/admin/courses/bin${location.search}`;
  const noun = KIND[r.kind].toLowerCase();
  return (
    <PanelBody
      foot={
        <Form method="post" action={here}>
          <input type="hidden" name="intent" value="restore" />
          <input type="hidden" name="kind" value={r.kind} />
          <input type="hidden" name="id" value={r.id} />
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            <KIcon name="restore" size={16} />
            Restore<span className="sr-only"> {r.title}</span>
          </button>
        </Form>
      }
    >
      <PanelHead lead={<Picture r={r} size={44} />} title={r.title} sub={KIND[r.kind]} />
      <PanelFacts
        facts={[
          { name: "Deleted", value: day(r.binnedAt) },
          { name: "Deleted by", value: r.binnedBy || <span className="k-dim">Not recorded</span> },
          { name: "Deleted for good", value: goneWords(r) },
        ]}
      />
      <PanelText>
        Nobody can open it while it is here. Restore puts it back with everything it had
        {r.kind === "bank" ? ", its questions included." : ": its reviews, sources and files included."}
      </PanelText>
      <section aria-label="Actions">
        <h4 className="k-sp-cap">Actions</h4>
        <div className="k-bulk">
          <AskFirst
            label={
              <>
                <KIcon name="trash" size={16} />
                Delete for good
              </>
            }
            openerClassName="k-bi out"
            title={`Delete this ${noun} for good?`}
            says={
              <>
                “{r.title}” will be deleted for good now, rather than on {day(r.goneOn)}
                {r.kind === "bank" ? ", with its questions." : ", with its reviews, sources and files."} This
                cannot be undone.
              </>
            }
            confirm="Delete for good"
            fields={{ intent: "delete", kind: r.kind, id: r.id }}
            action={here}
            disabled={busy}
          />
        </div>
      </section>
    </PanelBody>
  );
}

export default function RecycleBin({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const location = useLocation();
  useOpenWhenChosen(chosenIn(d, location.search)?.id);
  const asked = new URLSearchParams(location.search).get("sort") ?? "";
  const columns: ListColumn<Row>[] = [
    { header: "Name", main: true, sort: "title", cell: (r) => <Picture r={r} size={28} /> },
    { header: "Kind", sort: "kind", cell: (r) => KIND[r.kind] },
    {
      header: "Deleted",
      sort: "deleted",
      num: true,
      wide: true,
      cell: (r) => (
        <>
          {day(r.binnedAt)}
          {r.binnedBy && <span className="k-dim"> by {r.binnedBy}</span>}
        </>
      ),
    },
    { header: "Deleted for good", sort: "gone", num: true, keep: true, cell: (r) => goneWords(r) },
  ];
  return (
    <div className="k-page k-lp">
      <CoursesHead
        current="bin"
        title="Recycle bin"
        count={countLine(d)}
        lead={`Deleted courses, templates and question banks wait here for ${BIN_DAYS} days, with everything they had, then are deleted for good. Restore anything still wanted.`}
        message={
          actionData
            ? {
                ...actionData,
                more: actionData.back ? (
                  <Link className="b-lnk" to={actionData.back}>
                    Show it
                  </Link>
                ) : null,
              }
            : null
        }
      />
      <Form
        method="get"
        role="search"
        aria-label="Find in the recycle bin"
        className="k-ltools"
        preventScrollReset
      >
        {asked && <input type="hidden" name="sort" value={sortParam(d.sort)} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search the recycle bin</span>
          <input id="bin-q" name="q" type="search" defaultValue={d.q} placeholder="Search the bin" />
        </label>
      </Form>
      <SelectTable
        caption="In the recycle bin"
        one="item"
        rows={d.rows}
        total={d.rows.length}
        columns={columns}
        sort={asked ? d.sort : { by: "", down: false }}
        pick={false}
        second={(r) => `${KIND[r.kind]} · deleted for good ${goneWords(r)}`}
        empty={
          d.q ? (
            <>
              <span>Nothing in the bin matches.</span>
              <Link to="/admin/courses/bin" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            "The recycle bin is empty. A course, template or question bank you delete waits here first."
          )
        }
      />
    </div>
  );
}
