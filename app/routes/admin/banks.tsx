import "~/builder.css";
import { Form, Link, redirect, useLocation, useNavigation } from "react-router";
import { CoursesHead } from "~/components/courses-tabs";
import { IconSquare, KIcon } from "~/components/kanati";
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
import { AskFirst, Popup, PopupActions } from "~/components/popup";
import { BIN_DAYS } from "~/config/recycle-bin";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { requireStaff } from "~/server/admin.server";
import { createBank, listBanks } from "~/server/questions.server";
import { binBank } from "~/server/recycle-bin.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/banks";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Row = Loaded["banks"][number];

const countLine = (l: Loaded) =>
  `${l.everyone} ${l.everyone === 1 ? "bank" : "banks"} · ${l.ready} questions ready`;

const chosenIn = (l: Loaded, search: URLSearchParams | string) => {
  const id = oneChosen(search);
  return id ? (l.banks.find((b) => b.id === id) ?? null) : null;
};

/**
 * Naming a new bank is the view's main action, in a pop-up, as Courses and Templates have theirs in the top bar. The
 * top bar sits outside the page, so the form names where it goes.
 */
function NewBank() {
  const busy = useNavigation().state !== "idle";
  return (
    <Popup
      label={
        <>
          <KIcon name="plus" size={16} />
          New question bank
        </>
      }
      openerClassName="k-btn k-btn-pri"
      title="Name the question bank"
      intro="Name it for what its questions cover. You can change the name and add a description later."
    >
      <Form method="post" action="/admin/courses/banks">
        <label htmlFor="bank-title" className="k-label mb-1">
          Name
        </label>
        <input
          id="bank-title"
          name="title"
          required
          maxLength={200}
          className="k-field"
          placeholder="For example: Fire safety"
          autoComplete="off"
        />
        <PopupActions>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Create bank
          </button>
        </PopupActions>
      </Form>
    </Popup>
  );
}

// The top bar carries the view's name, how many banks there are and its main action, as on Courses and Templates;
// the right panel shows the bank chosen.
export const handle: FrameHandle<Loaded> = {
  title: "Question banks",
  guides: ["AUT-CRS-HT-05"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    actions: () => <NewBank />,
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Question bank",
            path: "/admin/courses/banks",
            search: at.search,
            content: <BankPanel d={l} />,
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Question banks | Courses | Administration" }];
}

/** Choosing a bank changes only the address's `sel`: every bank's details are already here. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["title", "ready", "draft"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "courses.manage");
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const sort = listSort(url.searchParams.get("sort"), SORTS, { by: "title", down: false });
  const all = (await listBanks(services.db)).map((b) => ({
    id: b.id,
    name: b.title,
    title: b.title,
    description: b.description,
    ready: b.ready,
    draft: b.draft,
  }));
  const shown = all.filter((b) => !q || `${b.title} ${b.description}`.toLowerCase().includes(q));
  return {
    q: url.searchParams.get("q") ?? "",
    sort,
    everyone: all.length,
    ready: all.reduce((n, b) => n + b.ready, 0),
    banks: url.searchParams.get("sort")
      ? sortRows(shown, sort, { title: (b) => b.title, ready: (b) => b.ready, draft: (b) => b.draft })
      : shown,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  const form = await request.formData();
  if (form.get("intent") === "delete") {
    // Deleting puts the bank in the recycle bin, from which it can be restored for 30 days (decision 0067).
    const r = await binBank(services.db, actor, String(form.get("id") ?? ""));
    return { message: r.message, error: !r.ok, done: r.ok ? "bin" : "" };
  }
  const r = await createBank(services.db, actor, String(form.get("title") ?? ""));
  if (!r.ok) return { message: r.message, error: true, done: "" };
  return redirect(`/admin/courses/banks/${r.id}`);
}

/**
 * The right panel: the bank chosen, its questions ready and in draft, with Open and Delete. Delete asks first and
 * puts the bank in the recycle bin; a bank whose questions a course uses is kept, and the page says so.
 */
function BankPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const b = chosenIn(d, location.search);
  if (!b)
    return (
      <PanelBody>
        <PanelNone>Choose a question bank to see it here.</PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody
      foot={
        <Link to={`/admin/courses/banks/${b.id}`} className="k-btn k-btn-pri">
          Open<span className="sr-only"> {b.title}</span>
        </Link>
      }
    >
      <PanelHead lead={<IconSquare icon="help" colour="#4B55E8" />} title={b.title} sub={b.description} />
      <PanelFacts
        facts={[
          { name: "Ready", value: String(b.ready) },
          { name: "Draft", value: String(b.draft) },
        ]}
      />
      <section aria-label="Actions">
        <h4 className="k-sp-cap">Actions</h4>
        <div className="k-bulk">
          <AskFirst
            label={
              <>
                <KIcon name="trash" size={16} />
                Delete this bank
              </>
            }
            openerClassName="k-bi out"
            title="Delete this question bank?"
            says={
              <>
                “{b.title}” and its questions move to the recycle bin. You can restore them from there for{" "}
                {BIN_DAYS} days; after that they are deleted for good. A bank whose questions a course uses is
                kept.
              </>
            }
            confirm="Delete this bank"
            fields={{ intent: "delete", id: b.id }}
            action={`/admin/courses/banks${location.search}`}
            disabled={busy}
          />
        </div>
      </section>
    </PanelBody>
  );
}

export default function Banks({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const location = useLocation();
  useOpenWhenChosen(chosenIn(d, location.search)?.id);
  const asked = new URLSearchParams(location.search).get("sort") ?? "";
  const columns: ListColumn<Row>[] = [
    {
      header: "Bank",
      main: true,
      sort: "title",
      cell: () => <IconSquare icon="help" colour="#4B55E8" big={false} />,
    },
    { header: "Ready", sort: "ready", num: true, keep: true, cell: (b) => b.ready },
    { header: "Draft", sort: "draft", num: true, cell: (b) => b.draft },
    { header: "Description", wide: true, cell: (b) => b.description || <span className="k-dim">None</span> },
  ];
  return (
    <div className="k-page k-lp">
      <CoursesHead
        current="banks"
        title="Question banks"
        count={countLine(d)}
        lead="Questions live in banks and are reused by knowledge checks and exams in any course. Give each question a topic, so checks and exams can draw from a topic."
        main={<NewBank />}
        message={
          actionData
            ? {
                ...actionData,
                more:
                  actionData.done === "bin" ? (
                    <Link className="b-lnk" to="/admin/courses/bin">
                      Open the recycle bin
                    </Link>
                  ) : null,
              }
            : null
        }
      />
      <Form
        method="get"
        role="search"
        aria-label="Find question banks"
        className="k-ltools"
        preventScrollReset
      >
        {asked && <input type="hidden" name="sort" value={sortParam(d.sort)} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search question banks</span>
          <input id="bank-q" name="q" type="search" defaultValue={d.q} placeholder="Search banks" />
        </label>
      </Form>
      <SelectTable
        caption="Question banks"
        one="bank"
        rows={d.banks}
        total={d.banks.length}
        columns={columns}
        sort={asked ? d.sort : { by: "", down: false }}
        pick={false}
        second={(b) => `${b.ready} ready, ${b.draft} draft`}
        empty={
          d.q ? (
            <>
              <span>No banks match.</span>
              <Link to="/admin/courses/banks" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            "No question banks yet. Choose New question bank to start one."
          )
        }
      />
    </div>
  );
}
