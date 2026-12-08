import { eq } from "drizzle-orm";
import { useEffect, useRef, useState } from "react";
import { data, Form, Link, useActionData, useFetcher, useLocation, useNavigation } from "react-router";
import { Pager, ReviewPanel, SendingProgress, ViewTabs } from "~/components/admin-list";
import { EmptyState } from "~/components/empty-state";
import { card, secondaryButton } from "~/components/forms";
import { blank, GroupForm, type Values } from "~/components/group-form";
import { KIcon, PhoneHead, Tag } from "~/components/kanati";
import {
  LIST_ACTION,
  type ListAction,
  ListActions,
  ListCheck,
  type ListColumn,
  PanelBody,
  PanelFacts,
  PanelHead,
  SelectedPanel,
  SelectTable,
  StandingStrip,
  type StripSegment,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { Popup, PopupActions } from "~/components/popup";
import { Term } from "~/components/term";
import { groups, settingChanges } from "~/db/schema";
import type { FrameHandle, FramePanel } from "~/lib/frame";
import { rowsRevalidate, selectionOf, withoutSelection } from "~/lib/list-selection";
import { listSort, sortParam } from "~/lib/list-sort";
import { requireStaff } from "~/server/admin.server";
import type { Database } from "~/server/db";
import { applyGroupChange, type GroupChange, getGroup, previewGroupChange } from "~/server/groups.server";
import {
  deleteEmptyGroups,
  GROUP_SORTS,
  groupStandings,
  type LeadStanding,
  listGroupsPage,
  membersOf,
  previewDeleteEmpty,
  previewLeadWelcome,
  resolveGroups,
  sendLeadWelcome,
} from "~/server/groups-admin.server";
import { pageSize, previewWelcome, sendWelcome } from "~/server/people-admin.server";
import { selectionFrom, selectionHidden } from "~/server/selection.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/groups";

type Loaded = Awaited<ReturnType<typeof loader>>;

const countLine = (l: Loaded) =>
  `${l.everyone.toLocaleString("en-GB")} ${l.everyone === 1 ? "group" : "groups"}`;

/** Import and Add group: the page's actions, in the top bar (and under the heading on a phone). */
function GroupsActions({ addOpen }: { addOpen: boolean }) {
  const location = useLocation();
  return (
    <>
      <Link to="/admin/groups/import" className="k-btn k-btn-alt">
        <KIcon name="upload" size={16} />
        Import<span className="sr-only"> from a spreadsheet</span>
      </Link>
      {!addOpen && (
        <Link
          to={`/admin/groups${withoutSelection(location.search, { add: "1", edit: "" })}`}
          className="k-btn k-btn-pri"
        >
          <KIcon name="plus" size={16} />
          <Term text="Add group" />
        </Link>
      )}
    </>
  );
}

/** What the right panel shows, from what the address says is chosen. */
function chosenIn(l: Loaded, search: URLSearchParams | string) {
  const sel = selectionOf(
    search,
    l.rows.map((r) => r.id),
    l.total,
  );
  const group = sel.one ? (l.rows.find((r) => r.id === sel.one) ?? null) : null;
  return { sel, group, count: group ? 1 : sel.count };
}

/** The panel is there only while a group is chosen or ticked: with none chosen the list has the whole width. */
function groupsPanel(l: Loaded, search: URLSearchParams): FramePanel | undefined {
  const { group, count } = chosenIn(l, search);
  if (!count) return undefined;
  return {
    label: count > 1 ? "Groups selected" : "Group",
    count: count || undefined,
    content: <GroupsPanel d={l} />,
    // On a phone a group comes up as a sheet; closing it lets go of it. Ticked rows wait for "Actions".
    sheet: {
      state: group ? "open" : count ? "ready" : "none",
      closeTo: `/admin/groups${group ? withoutSelection(search.toString()) : `?${search}`}`,
    },
  };
}

// The top bar carries the page's name, how many groups there are and its actions; the right panel shows the group
// or groups chosen in the list.
export const handle: FrameHandle<Loaded> = {
  title: "Groups",
  guides: ["ADM-PEO-HT-03"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    actions: (l) => (l ? <GroupsActions addOpen={l.addOpen} /> : null),
    panel: (l, at) => (l ? groupsPanel(l, at.search) : undefined),
  },
};

export function meta() {
  return [{ title: "Groups | Administration" }];
}

/** Choosing or ticking groups changes only the address's `sel`: every row's details are already here. */
export const shouldRevalidate = rowsRevalidate;

const tabs = [
  { to: "/admin/groups", label: "Groups" },
  { to: "/admin/groups/settings", label: "Group settings" },
];
const FILTERS = ["q", "lead", "people"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { access } = await requireStaff(services, request, "groups.manage");
  const url = new URL(request.url);
  const filters = Object.fromEntries(FILTERS.map((k) => [k, url.searchParams.get(k) ?? ""]));
  const size = pageSize(url.searchParams.get("size"));
  const sort = listSort(url.searchParams.get("sort"), GROUP_SORTS, { by: "name", down: false });
  const list = await listGroupsPage(
    services.db,
    filters,
    Number(url.searchParams.get("page") ?? 1),
    size,
    sort,
  );
  const editId = url.searchParams.get("edit");
  const editing = editId ? await getGroup(services.db, editId) : null;
  return {
    ...list,
    size,
    sort,
    filters,
    standings: await groupStandings(services.db, filters),
    everyone: await services.db.$count(groups),
    canPeople: access.permissions.includes("people.manage"),
    addOpen: url.searchParams.get("add") === "1",
    editing: editing
      ? {
          id: editing.id,
          name: editing.name,
          ref: editing.ref,
          description: editing.description,
          leadEmail: editing.leadEmail ?? "",
        }
      : null,
  };
}

type Op = "lead-welcome" | "members-welcome" | "delete-empty";
type Result =
  | {
      stage: "review";
      intent: string;
      lines: string[];
      hidden: Record<string, string | string[]>;
      apply: string;
      again?: string;
    }
  | {
      stage: "group-errors";
      op: "add" | "edit";
      id: string;
      values: Values;
      errors: Record<string, string>;
      leadWelcome: boolean;
    }
  | { stage: "sending"; batchId: string; what: string; message: string }
  | { stage: "saved"; message: string; changeId?: string }
  | { stage: "error" | "undone"; message: string; ok?: boolean };

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

async function groupIdFromChange(db: Database, changeId: string) {
  const [c] = await db
    .select({ key: settingChanges.key })
    .from(settingChanges)
    .where(eq(settingChanges.id, changeId));
  return c?.key.startsWith("group:") ? c.key.slice(6) : null;
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "groups.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const fail = (message: string) => data<Result>({ stage: "error", message }, { status: 400 });

  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    return data<Result>({ stage: "undone", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }

  // ----- Add a group, or edit one's details -----
  const formOp = form.get("op");
  if ((intent === "review" || intent === "group-apply") && (formOp === "add" || formOp === "edit")) {
    const id = String(form.get("id") ?? "");
    const values: Values = {
      name: String(form.get("name") ?? ""),
      ref: String(form.get("ref") ?? ""),
      description: String(form.get("description") ?? ""),
      leadEmail: String(form.get("leadEmail") ?? ""),
    };
    const leadWelcome = form.get("leadWelcome") === "1";
    const change: GroupChange = formOp === "add" ? { op: "add", values } : { op: "edit", id, values };
    if (intent === "group-apply") {
      const r = await applyGroupChange(services.db, actor, change);
      if (!r.ok)
        return data<Result>(
          { stage: "group-errors", op: formOp, id, values, errors: r.errors, leadWelcome },
          { status: 400 },
        );
      if (leadWelcome && values.leadEmail.trim()) {
        const groupId = formOp === "edit" ? id : await groupIdFromChange(services.db, r.changeId);
        const s = groupId ? await sendLeadWelcome(services.db, actor, [groupId], false) : { batchId: null };
        if (s.batchId)
          return data<Result>({
            stage: "sending",
            batchId: s.batchId,
            what: "the group lead's welcome",
            message: r.message,
          });
      }
      return data<Result>({ stage: "saved", message: r.message, changeId: r.changeId });
    }
    const p = await previewGroupChange(services.db, change);
    if (!p.ok)
      return data<Result>(
        { stage: "group-errors", op: formOp, id, values, errors: p.errors, leadWelcome },
        { status: 400 },
      );
    const lines = [
      ...p.lines,
      ...(leadWelcome && values.leadEmail.trim() ? ["Send the group lead their welcome email"] : []),
    ];
    return data<Result>({
      stage: "review",
      intent: "group-apply",
      lines,
      hidden: { op: formOp, id, ...values, ...(leadWelcome ? { leadWelcome: "1" } : {}) },
      apply: "Apply",
    });
  }

  // ----- Actions for the groups chosen in the list -----
  const op = String(formOp) as Op;
  if (!["lead-welcome", "members-welcome", "delete-empty"].includes(op)) return fail("Unknown request.");
  const selection = selectionFrom(form);
  const ids = await resolveGroups(services.db, selection);
  if (ids.length === 0) return fail("Choose at least one group.");
  const hidden = { op, ...selectionHidden(selection) };
  const again = form.get("again") === "1";
  const apply = intent === "apply";

  if (op === "lead-welcome") {
    if (apply) {
      const s = await sendLeadWelcome(services.db, actor, ids, again);
      if (!s.batchId) return fail("No group leads to send it to.");
      return data<Result>({
        stage: "sending",
        batchId: s.batchId,
        what: "the group lead's welcome",
        message: "",
      });
    }
    const p = await previewLeadWelcome(services.db, ids, false);
    return data<Result>({
      stage: "review",
      intent: "apply",
      lines: [
        `Send the group lead's welcome to ${plural(p.toSend, "group lead", "group leads")}`,
        ...(p.noLead ? [`Skipped: ${plural(p.noLead, "group has", "groups have")} no lead yet`] : []),
        ...(p.alreadySent
          ? [`Skipped: ${plural(p.alreadySent, "lead has", "leads have")} already been sent it`]
          : []),
        ...(p.deactivated ? [`Skipped: ${plural(p.deactivated, "lead is", "leads are")} deactivated`] : []),
      ],
      hidden,
      apply: "Send",
      again: p.alreadySent ? `Send again to the ${p.alreadySent} already sent it` : undefined,
    });
  }

  if (op === "members-welcome") {
    if (!access.permissions.includes("people.manage"))
      return fail("You can't send emails to people. Ask someone who can manage people.");
    const people = await membersOf(services.db, ids);
    if (apply) {
      const s = await sendWelcome(services.db, actor, people, again);
      if (!s.batchId) return fail("No one to send it to.");
      return data<Result>({ stage: "sending", batchId: s.batchId, what: "the welcome email", message: "" });
    }
    const p = await previewWelcome(services.db, people, false);
    return data<Result>({
      stage: "review",
      intent: "apply",
      lines: [
        `Send the welcome email to ${plural(p.toSend, "person", "people")} in ${plural(ids.length, "group", "groups")}`,
        ...(p.alreadySent
          ? [`Skipped: ${plural(p.alreadySent, "person has", "people have")} already been sent it`]
          : []),
        ...(p.deactivated
          ? [`Skipped: ${plural(p.deactivated, "person is", "people are")} deactivated`]
          : []),
      ],
      hidden,
      apply: "Send",
      again: p.alreadySent ? `Send again to the ${p.alreadySent} already sent it` : undefined,
    });
  }

  if (apply) {
    const r = await deleteEmptyGroups(services.db, actor, ids);
    return r.ok
      ? data<Result>({ stage: "saved", message: r.message, changeId: r.changeId })
      : fail(r.message);
  }
  const p = await previewDeleteEmpty(services.db, ids);
  if (!p.ok) return fail(p.message);
  return data<Result>({ stage: "review", intent: "apply", lines: p.lines, hidden, apply: "Delete" });
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
});
type Row = Loaded["rows"][number];

/** Where a group's lead stands, in the words the strip and the panel use. */
const STANDING: Record<LeadStanding, { label: string; tone: StripSegment["tone"] }> = {
  "signed-in": { label: "Lead signed in", tone: "strong" },
  sent: { label: "Welcome sent", tone: "mid" },
  "not-sent": { label: "Welcome not sent", tone: "faint" },
  none: { label: "No lead yet", tone: "off" },
};

/** The lead's welcome, as a status mark. */
function LeadMark({ g }: { g: Row }) {
  return g.lead === "none" ? (
    <span className="k-dim">No lead yet</span>
  ) : g.lead === "signed-in" ? (
    <Tag tone="ok">Signed in</Tag>
  ) : g.lead === "deactivated" ? (
    <Tag tone="bad">Deactivated</Tag>
  ) : g.lead === "sending" ? (
    <Tag tone="accent">Sending</Tag>
  ) : g.lead === "sent" && g.leadSentAt ? (
    <Tag tone="warn">Sent {dateFormat.format(new Date(g.leadSentAt))}</Tag>
  ) : (
    <Tag>Welcome not sent</Tag>
  );
}

/** Every action Groups has for the rows chosen. For one group, only the ones that fit it. */
function actionsFor(d: Loaded, group?: Row): ListAction[] {
  return [
    ...(group?.lead === "none"
      ? []
      : [{ key: "lead-welcome", label: "Send group lead welcome", icon: "mail" } as const]),
    ...(d.canPeople && (!group || group.people > 0)
      ? [{ key: "members-welcome", label: "Send members' welcome", icon: "mail" } as const]
      : []),
    { key: "export", label: "Export", icon: "download", download: "/admin/groups/export" },
    ...(group && group.people > 0
      ? []
      : [{ key: "delete-empty", label: "Delete empty groups", icon: "x", danger: true } as const]),
  ];
}

/**
 * The right panel: the group chosen in the list (its Ref No, lead, people and when it was added, and its actions),
 * or, with several rows ticked, the actions for all of them. The frame draws it from the page's handle, outside the
 * page itself, so it reads what is chosen from the address.
 */
function GroupsPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const { sel, group } = chosenIn(d, location.search);
  const filters = Object.fromEntries(Object.entries(d.filters).filter(([, v]) => v));
  const pageIds = d.rows.map((r) => r.id);

  if (group)
    return (
      <PanelBody
        foot={
          <>
            <Link to={`/admin/groups/${group.id}`} className="k-btn k-btn-pri">
              Open full page
            </Link>
            <Link
              to={`/admin/groups${withoutSelection(location.search, { edit: group.id, add: "" })}`}
              className="k-btn k-btn-alt"
            >
              Edit<span className="sr-only"> {group.name}</span>
            </Link>
          </>
        }
      >
        <ListCheck action="/admin/groups" />
        <PanelHead title={group.name} sub={group.description || undefined} />
        <PanelFacts
          facts={[
            { name: "Ref No", value: group.ref || <span className="k-dim">None</span> },
            {
              name: "Group lead",
              value: group.leadName ? (
                <>
                  {group.leadName}
                  <span className="k-em2 block">{group.leadEmail}</span>
                </>
              ) : (
                <span className="k-dim">No lead yet</span>
              ),
            },
            ...(group.lead === "none" ? [] : [{ name: "Lead's welcome", value: <LeadMark g={group} /> }]),
            { name: "People", value: group.people.toLocaleString("en-GB") },
            { name: "Added", value: dateFormat.format(new Date(group.createdAt)) },
          ]}
        />
        <section aria-label="Actions">
          <h4 className="k-sp-cap">Actions</h4>
          <ListActions
            action="/admin/groups"
            ids={[group.id]}
            all={false}
            filters={filters}
            actions={actionsFor(d, group)}
          />
        </section>
      </PanelBody>
    );

  if (sel.count > 0)
    return (
      <PanelBody>
        <ListCheck action="/admin/groups" />
        <SelectedPanel noun="groups" pageIds={pageIds} total={d.total}>
          {({ ids, all }) => (
            <>
              <ListActions
                action="/admin/groups"
                ids={ids}
                all={all}
                filters={filters}
                actions={actionsFor(d)}
              />
              <p className="k-sp-note">
                What you choose applies to every group selected. You are shown what will happen before
                anything changes, and deleting can be undone afterwards.
              </p>
            </>
          )}
        </SelectedPanel>
      </PanelBody>
    );

  return (
    <PanelBody>
      <ListCheck action="/admin/groups" />
      <p className="k-sp-none">Choose a group to see it here. Tick several to act on them together.</p>
    </PanelBody>
  );
}

export default function Groups({ loaderData }: Route.ComponentProps) {
  const sent = useActionData<typeof action>() as Result | undefined;
  // Actions on the groups chosen are sent from the panel; what happened is said here, above the list.
  const fetcher = useFetcher<Result>({ key: LIST_ACTION });
  const done =
    fetcher.data && fetcher.data.stage !== "review" && fetcher.data.stage !== "error"
      ? fetcher.data
      : undefined;
  // Whichever answered last is the one shown.
  const [latest, setLatest] = useState<"page" | "panel">("page");
  const seen = useRef<{ sent?: Result; done?: Result }>({ sent, done });
  useEffect(() => {
    if (seen.current.done !== done && done) setLatest("panel");
    else if (seen.current.sent !== sent && sent) setLatest("page");
    seen.current = { sent, done };
  }, [sent, done]);
  const result = latest === "panel" && done ? done : (sent ?? done);
  const busy = useNavigation().state !== "idle" || fetcher.state !== "idle";
  const location = useLocation();
  const here = `${location.pathname}${location.search}`;
  const d = loaderData;
  const listUrl = `/admin/groups${withoutSelection(location.search, { add: "", edit: "" })}`;
  const errorsFor = (op: "add" | "edit") =>
    result?.stage === "group-errors" && result.op === op ? result : null;
  const addErr = errorsFor("add");
  const editErr = errorsFor("edit");
  const welcomeBox = (checked: boolean) => (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" name="leadWelcome" value="1" defaultChecked={checked} className="k-check" />
      <Term text={"Send the group lead their welcome email"} />
    </label>
  );

  // Choosing a group opens the panel if it was folded away; on a tablet it slides over the list.
  useOpenWhenChosen(chosenIn(d, location.search).group?.id);

  const columns: ListColumn<Row>[] = [
    { header: "Name", main: true, sort: "name", cell: () => null },
    { header: "Ref No", sort: "ref", wide: true, cell: (g) => g.ref || <span className="k-dim">None</span> },
    {
      header: "Group lead",
      sort: "lead",
      cell: (g) =>
        g.lead === "none" ? (
          <span className="k-dim">No lead yet</span>
        ) : (
          <>
            {g.leadName}
            <span className="k-em2 block">{g.leadEmail}</span>
          </>
        ),
    },
    { header: "Lead's welcome", keep: true, cell: (g) => <LeadMark g={g} /> },
    { header: "People", sort: "people", num: true, cell: (g) => g.people.toLocaleString("en-GB") },
    {
      header: "Added",
      sort: "added",
      wide: true,
      num: true,
      cell: (g) => <span className="k-dim">{dateFormat.format(new Date(g.createdAt))}</span>,
    },
  ];

  // The people filter sits behind "Filters"; it says how many are in use.
  const extra = d.filters.people ? 1 : 0;
  const filtered = Boolean(d.filters.q || d.filters.lead || d.filters.people);
  const sortValue = sortParam(d.sort);
  // What the address goes on holding when the strip or the search asks for the list again.
  const kept = { size: String(d.size), sort: sortValue === "name" ? "" : sortValue };
  const segments: StripSegment[] = (["signed-in", "sent", "not-sent", "none"] as const).map((k) => ({
    key: k,
    label: STANDING[k].label,
    tone: STANDING[k].tone,
    count: d.standings[k],
  }));
  const standing = segments.reduce((n, s) => n + s.count, 0);

  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name, its count and its actions are here instead. */}
        <PhoneHead title="Groups" sub={countLine(d)} foot>
          <GroupsActions addOpen={d.addOpen} />
        </PhoneHead>

        {d.addOpen && (
          <section aria-labelledby="add-heading" className={`${card} space-y-4`}>
            <h2 id="add-heading" className="k-ct">
              <Term text={"Add a group"} />
            </h2>
            <GroupForm
              key={d.total}
              op="add"
              values={addErr?.values ?? blank}
              errors={addErr?.errors ?? {}}
              busy={busy}
              cancelTo={listUrl}
              extra={welcomeBox(addErr ? addErr.leadWelcome : true)}
            />
          </section>
        )}
        {d.editing && result?.stage !== "saved" && result?.stage !== "sending" && (
          <section aria-labelledby="edit-heading" className={`${card} space-y-4`}>
            <h2 id="edit-heading" className="k-ct">
              Edit {d.editing.name}
            </h2>
            <GroupForm
              op="edit"
              id={d.editing.id}
              values={editErr?.values ?? d.editing}
              errors={editErr?.errors ?? {}}
              busy={busy}
              cancelTo={listUrl}
              extra={welcomeBox(editErr ? editErr.leadWelcome : false)}
            />
          </section>
        )}

        {result?.stage === "review" && (
          <ReviewPanel
            lines={result.lines}
            hidden={result.hidden}
            intent={result.intent}
            applyLabel={result.apply}
            cancelTo={here}
            busy={busy}
            again={result.again ? { label: result.again } : undefined}
          />
        )}
        {result?.stage === "group-errors" && result.errors._ && (
          <p role="alert" className="k-note k-note-bad">
            {result.errors._}
          </p>
        )}
        {result?.stage === "sending" && (
          <>
            {result.message && <p className="text-sm">{result.message}</p>}
            <SendingProgress batchId={result.batchId} what={result.what} />
          </>
        )}
        {result?.stage === "saved" && (
          <div className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3">
            <p role="status">{result.message} Listed in the change history.</p>
            {result.changeId && (
              <fetcher.Form method="post" action="/admin/groups">
                <input type="hidden" name="intent" value="undo" />
                <input type="hidden" name="changeId" value={result.changeId} />
                <button type="submit" className={secondaryButton} disabled={busy}>
                  Undo
                </button>
              </fetcher.Form>
            )}
          </div>
        )}
        {(result?.stage === "error" || result?.stage === "undone") && (
          <p
            role={result.stage === "undone" && result.ok ? "status" : "alert"}
            className={`k-note ${result.stage === "undone" && result.ok ? "k-note-ok" : "k-note-bad"}`}
          >
            {result.message}
          </p>
        )}
      </div>

      {standing > 0 && (
        <StandingStrip
          figure={standing}
          noun={standing === 1 ? "group" : "groups"}
          name="Where every group's lead stands"
          param="lead"
          chosen={d.filters.lead ?? ""}
          segments={segments}
          keep={{
            ...kept,
            ...Object.fromEntries(Object.entries(d.filters).filter(([k]) => k !== "lead")),
          }}
        />
      )}

      <Form method="get" role="search" aria-label="Find groups" className="k-ltools" preventScrollReset>
        <input type="hidden" name="size" value={d.size} />
        {kept.sort && <input type="hidden" name="sort" value={kept.sort} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search by name or Ref No</span>
          <input id="q" name="q" type="search" defaultValue={d.filters.q} placeholder="Search groups" />
        </label>
        <Popup
          label={
            <>
              <KIcon name="filter" size={16} className="mr-2" />
              Filters{extra ? ` (${extra})` : ""}
            </>
          }
          openerClassName="k-chip"
          title="Filter the groups"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                [
                  "lead",
                  "Group lead",
                  [
                    ["", "Any"],
                    ["none", "No lead yet"],
                    ["not-welcomed", "Welcome never sent"],
                    ["not-sent", "Welcome not sent, not signed in"],
                    ["sent", "Welcome sent, not signed in"],
                    ["signed-in", "Signed in"],
                  ],
                ],
                [
                  "people",
                  "People",
                  [
                    ["", "Any"],
                    ["none", "No people yet"],
                  ],
                ],
              ] as [string, string, string[][]][]
            ).map(([name, label, options]) => (
              <div key={name} className="space-y-1">
                <label htmlFor={`filter-${name}`} className="k-label">
                  {label}
                </label>
                <select
                  id={`filter-${name}`}
                  name={name}
                  defaultValue={d.filters[name] ?? ""}
                  className="k-select"
                >
                  {options.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri">
              Show
            </button>
          </PopupActions>
        </Popup>
        <span className="flex-1" />
        <ViewTabs title="Groups" tabs={tabs} />
      </Form>

      <SelectTable
        caption="Groups"
        one="group"
        rows={d.rows}
        total={d.total}
        columns={columns}
        sort={d.sort}
        second={(g) =>
          `${g.leadName ? `Lead ${g.leadName}` : "No lead yet"} · ${plural(g.people, "person", "people")}`
        }
        empty={
          filtered ? (
            <>
              <Term text="No groups match." />
              <Link to={`/admin/groups?size=${d.size}`} className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <EmptyState
              icon="people"
              title={<Term text="No groups yet" />}
              line={
                <Term text="Groups gather people, such as a team or a site, so you can enrol them together and give each group a lead." />
              }
              // No link of its own: Add group is already the page's main action, in the top bar or at the foot.
            />
          )
        }
        footer={
          <Pager
            page={d.page}
            pages={d.pages}
            total={d.total}
            size={d.size}
            noun="groups"
            one="group"
            storageKey="oslms.size.groups"
            inCard
          />
        }
      />
    </div>
  );
}
