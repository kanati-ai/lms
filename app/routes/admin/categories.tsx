import { useEffect, useRef } from "react";
import { data, Form, useLocation, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { PhoneHead } from "~/components/kanati";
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
import { LiveSay } from "~/components/live-say";
import { menuPermission } from "~/config/admin-menu";
import type { Entry } from "~/config/catalogue";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { listSort, sortRows } from "~/lib/list-sort";
import { requireStaff } from "~/server/admin.server";
import { bringInTyped, type CatalogueOp, catalogueUsage, changeCatalogue } from "~/server/catalogue.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/categories";

type Loaded = Awaited<ReturnType<typeof loader>>;

const PATH = "/admin/categories";
const countLine = (l: Loaded) =>
  `${l.lists.categories.length} ${l.lists.categories.length === 1 ? "category" : "categories"} · ${l.lists.tags.length} ${l.lists.tags.length === 1 ? "tag" : "tags"}`;

// The top bar names the page and counts both lists; the right panel shows the category or tag chosen, with the
// ways to change it.
export const handle: FrameHandle<Loaded> = {
  title: "Categories and tags",
  guides: ["ADM-CRS-HT-05"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    panel: (l, at) =>
      l
        ? onePanel({
            label: chosenOf(l, at.search)?.list === "tags" ? "Tag" : "Category",
            path: PATH,
            search: at.search,
            content: <EntryPanel d={l} />,
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Categories and tags | Administration" }];
}

/** Both lists are in the loader's data: choosing a category or tag does not fetch them again. */
export const shouldRevalidate = rowsRevalidate;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, menuPermission("/admin/categories"));
  // On the visitor demo opening a page writes nothing (decision 0030), so the lists are shown but not saved.
  const lists = await bringInTyped(services.db, actor, services.siteName, { keep: !services.demoVisitors });
  // Tags can be put in order by name or by how many courses use them; categories keep the catalogue's order.
  const tagSort = listSort(new URL(request.url).searchParams.get("sort"), ["name", "courses"], {
    by: "",
    down: false,
  });
  return { lists, usage: await catalogueUsage(services.db, lists), tagSort };
}

type Result = { ok: boolean; message: string; changeId?: string | null };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/categories"));
  const form = await request.formData();
  const get = (k: string) => String(form.get(k) ?? "");
  const intent = get("intent");
  if (intent === "undo") {
    const r = await undoAnyChange(services.db, actor, access, get("changeId"), services.siteName);
    return data<Result>(r, { status: r.ok ? 200 : 409 });
  }
  const list = get("list") === "tags" ? "tags" : "categories";
  const op: CatalogueOp | null =
    intent === "add"
      ? { op: "add", list, name: get("name") }
      : intent === "rename"
        ? { op: "rename", list, key: get("key"), name: get("name") }
        : intent === "up" || intent === "down"
          ? { op: "move", list, key: get("key"), by: intent === "up" ? -1 : 1 }
          : intent === "merge"
            ? { op: "merge", list, key: get("key"), into: get("into") }
            : intent === "delete"
              ? { op: "delete", list, key: get("key") }
              : null;
  if (!op) return data<Result>({ ok: false, message: "That action is not recognised." }, { status: 400 });
  const r = await changeCatalogue(services.db, actor, op, services.siteName);
  return data<Result>(r, { status: r.ok ? 200 : 400 });
}

type ListKey = "categories" | "tags";
type Row = { id: string; name: string; courses: number; at: number };

const words = { categories: { one: "category", title: "Categories" }, tags: { one: "tag", title: "Tags" } };
const courses = (n: number) => (n === 1 ? "1 course" : `${n} courses`);

/** The rows of one list, in the order the page shows them. */
function rowsOf(l: Loaded, list: ListKey): Row[] {
  const rows = l.lists[list].map((e: Entry, i: number) => ({
    id: e.key,
    name: e.name,
    courses: l.usage[list][e.key] ?? 0,
    at: i,
  }));
  // Categories keep the catalogue's order, which is the point of them; tags can be put in order.
  return list === "tags"
    ? sortRows(rows, l.tagSort, { name: (r) => r.name, courses: (r) => r.courses })
    : rows;
}

/** The category or tag the address says is chosen, and which list it is in. */
function chosenOf(l: Loaded, search: URLSearchParams | string) {
  const id = oneChosen(search);
  for (const list of ["categories", "tags"] as const) {
    const rows = rowsOf(l, list);
    const i = rows.findIndex((r) => r.id === id);
    if (i >= 0) return { list, row: rows[i] as Row, first: i === 0, last: i === rows.length - 1, rows };
  }
  return null;
}

/**
 * The right panel: the category or tag chosen, how many courses use it, and every way to change it (move it,
 * rename it, merge it into another, delete it while no course uses it). Each form is sent to the page, which says
 * what happened above the lists, with Undo.
 */
function EntryPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const at = chosenOf(d, location.search);
  if (!at)
    return (
      <PanelBody>
        <PanelNone>Choose a category or tag to rename, move, merge or delete it.</PanelNone>
      </PanelBody>
    );
  const { list, row: e, first, last, rows } = at;
  const what = words[list].one;
  // Sent to the page as it is, so the same category or tag stays chosen after a change.
  const here = `${PATH}${location.search}`;
  const hidden = (intent: string) => (
    <>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="list" value={list} />
      <input type="hidden" name="key" value={e.id} />
    </>
  );
  return (
    <PanelBody>
      <PanelHead title={e.name} sub={what === "tag" ? "Tag" : "Category"} />
      <PanelFacts facts={[{ name: "Used by", value: courses(e.courses) }]} />
      {list === "categories" && (
        <div className="k-sp-form">
          <span className="k-label">Place in the catalogue</span>
          <div>
            {(["up", "down"] as const).map((dir) => (
              <Form key={dir} method="post" action={here}>
                {hidden(dir)}
                <button
                  type="submit"
                  className={`${secondaryButton} k-btn-sm`}
                  disabled={busy || (dir === "up" ? first : last)}
                >
                  Move {dir}
                </button>
              </Form>
            ))}
          </div>
        </div>
      )}
      <Form method="post" action={here} className="k-sp-form">
        {hidden("rename")}
        <label htmlFor={`rename-${e.id}`} className="k-label">
          Rename
        </label>
        <div>
          <input
            id={`rename-${e.id}`}
            key={e.id}
            name="name"
            required
            defaultValue={e.name}
            maxLength={list === "categories" ? 80 : 40}
            className="k-field"
          />
          <button type="submit" className={secondaryButton} disabled={busy}>
            Save
          </button>
        </div>
      </Form>
      {rows.length > 1 && (
        <Form method="post" action={`${PATH}`} className="k-sp-form">
          {hidden("merge")}
          <label htmlFor={`merge-${e.id}`} className="k-label">
            Merge into
          </label>
          <div>
            <select id={`merge-${e.id}`} name="into" className="k-select">
              {rows
                .filter((x) => x.id !== e.id)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
            <button type="submit" className={secondaryButton} disabled={busy}>
              Merge
            </button>
          </div>
        </Form>
      )}
      <div className="k-sp-form">
        {e.courses === 0 ? (
          <Form method="post" action={PATH}>
            {hidden("delete")}
            <button type="submit" className={`${secondaryButton} k-btn-sm text-(--badt)`} disabled={busy}>
              Delete {e.name}
            </button>
          </Form>
        ) : (
          <p className="k-hint">In use, so it can be merged but not deleted.</p>
        )}
      </div>
    </PanelBody>
  );
}

/** One of the two lists: the way to add to it, then its table. */
function ListSection({ d, list }: { d: Loaded; list: ListKey }) {
  const busy = useNavigation().state !== "idle";
  const { one, title } = words[list];
  const rows = rowsOf(d, list);
  // Once one is added, the box is emptied and keeps focus for the next, rather than focus being lost while the
  // Add button waits (WCAG 2.4.3).
  const field = useRef<HTMLInputElement>(null);
  const count = useRef(rows.length);
  useEffect(() => {
    if (rows.length === count.current) return;
    const added = rows.length > count.current;
    count.current = rows.length;
    const f = field.current;
    if (!f || !added || !f.value) return;
    f.value = "";
    if (document.activeElement === document.body || f.form?.contains(document.activeElement)) f.focus();
  }, [rows.length]);
  const columns: ListColumn<Row>[] = [
    { header: "Name", main: true, sort: list === "tags" ? "name" : undefined, cell: () => null },
    {
      header: "Courses",
      sort: list === "tags" ? "courses" : undefined,
      num: true,
      keep: true,
      cell: (r) => courses(r.courses),
    },
  ];
  return (
    <section aria-labelledby={`${list}-h`} className="min-w-0">
      <div className="k-ltools">
        <h2 id={`${list}-h`} className="k-ct mr-auto">
          {title}
        </h2>
        <Form method="post" action={PATH} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="intent" value="add" />
          <input type="hidden" name="list" value={list} />
          <label htmlFor={`new-${list}`} className="text-sm text-(--ink2)">
            New {one}
          </label>
          <input
            ref={field}
            id={`new-${list}`}
            name="name"
            required
            maxLength={list === "categories" ? 80 : 40}
            placeholder={`New ${one}`}
            className="k-field w-48"
          />
          <button type="submit" className={secondaryButton} disabled={busy}>
            Add
          </button>
        </Form>
      </div>
      <SelectTable
        caption={title}
        one={one}
        pick={false}
        rows={rows}
        total={rows.length}
        columns={columns}
        // Categories are in the catalogue's own order, which only Move up and Move down change.
        sort={list === "tags" ? d.tagSort : { by: "", down: false }}
        second={(r) => courses(r.courses)}
        empty={<span>No {list} yet. Add one above.</span>}
      />
    </section>
  );
}

export default function Categories({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  useOpenWhenChosen(chosenOf(d, location.search)?.row.id);
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        <PhoneHead title="Categories and tags" sub={countLine(d)} />
        <p className="k-cs max-w-[75ch]">
          Categories group the catalogue, in the order shown here; tags help people filter it. A course has
          one category and any number of tags, chosen in the course's Brief.
        </p>
        <LiveSay
          message={
            actionData
              ? `${actionData.message}${actionData.changeId ? " Listed in the change history." : ""}`
              : null
          }
          urgent={Boolean(actionData && !actionData.ok)}
          token={actionData}
        />
        {actionData && (
          <div
            className={`k-note flex flex-wrap items-center justify-between gap-3 ${
              actionData.ok ? "k-note-ok" : "k-note-bad"
            }`}
          >
            <p>
              {actionData.message}
              {actionData.changeId ? " Listed in the change history." : ""}
            </p>
            {actionData.changeId && (
              <Form method="post" action={`${PATH}${location.search}`}>
                <input type="hidden" name="intent" value="undo" />
                <input type="hidden" name="changeId" value={actionData.changeId} />
                <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                  Undo
                </button>
              </Form>
            )}
          </div>
        )}
      </div>
      <div className="grid items-start gap-x-px min-[1180px]:grid-cols-2">
        <ListSection d={d} list="categories" />
        <ListSection d={d} list="tags" />
      </div>
    </div>
  );
}
