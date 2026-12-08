import { sql } from "drizzle-orm";
import { useEffect, useRef, useState } from "react";
import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useFetcher,
  useLocation,
  useNavigation,
} from "react-router";
import { Pager, ReviewPanel, SendingProgress, ViewTabs } from "~/components/admin-list";
import { DeletionNotice } from "~/components/deletion-notice";
import { EmptyState } from "~/components/empty-state";
import { card, input, secondaryButton } from "~/components/forms";
import { HelpHint } from "~/components/help-hint";
import { Avatar, KIcon, Tag } from "~/components/kanati";
import {
  LIST_ACTION,
  type ListAction,
  ListActions,
  ListCheck,
  type ListColumn,
  PanelBody,
  PanelFacts,
  Progress,
  SelectedPanel,
  SelectTable,
  ShowLinks,
  StandingStrip,
  type StripSegment,
} from "~/components/list-parts";
import { Popup, PopupActions, usePopupClose } from "~/components/popup";
import { Term } from "~/components/term";
import { isEmailAddress } from "~/config/email-address";
import { allUserTypes, isUserType, offeredUserTypes, userTypeOf, within } from "~/config/permissions";
import { returnTo } from "~/config/policies";
import { activeFields, type FieldDef, showValue } from "~/config/profile-fields";
import { loadSettings } from "~/config/store.server";
import { groups, user } from "~/db/schema";
import { type FrameHandle, type FramePanel, openFramePanel } from "~/lib/frame";
import { oneChosen, selectionOf, selectionRevalidate, withoutSelection } from "~/lib/list-selection";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { isSealedSearch, openSearch, sealSearch } from "~/server/crypto.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { applyMembership, previewMembership } from "~/server/members.server";
import { addPerson, grantable, notOffered } from "~/server/people.server";
import {
  applyBulkPeople,
  type BulkChange,
  listPeoplePage,
  pageSize,
  peopleSort,
  peopleStandings,
  personGlance,
  previewBulkPeople,
  previewWelcome,
  resolvePeople,
  type Standing,
  sendWelcome,
} from "~/server/people-admin.server";
import { emailIs } from "~/server/people-store.server";
import { openRequests } from "~/server/policies.server";
import { valuesOf } from "~/server/profile-fields.server";
import { selectionFrom, selectionHidden } from "~/server/selection.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/people";

type Loaded = Awaited<ReturnType<typeof loader>>;

const countsLine = (l: Loaded) =>
  `${plural(l.everyone, "person", "people")} · ${l.active.toLocaleString("en-GB")} active`;

/** One way of adding people, in the Add people box: its name is the link, with a line about it. */
function AddChoice({ to, name, about }: { to: string; name: string; about: string }) {
  const close = usePopupClose();
  return (
    <div className="k-opt k-opt-l">
      <div>
        <Link to={to} onClick={close} className="font-semibold">
          {name}
        </Link>
        <p className="k-hint">{about}</p>
      </div>
    </div>
  );
}

/**
 * Add people: the page's one main button, in the top bar (and under the heading on a phone). It opens every way
 * of adding people there is: one person, or many from a spreadsheet.
 */
function AddPeople() {
  const location = useLocation();
  return (
    <Popup
      label={
        <>
          <KIcon name="plus" size={16} />
          Add people
        </>
      }
      openerClassName="k-btn k-btn-pri"
      openerAttrs={{ "data-tour": "add-people" }}
      title="Add people to the site"
    >
      <div className="k-pick">
        <AddChoice
          to={`/admin/people${withoutSelection(location.search, { add: "1" })}`}
          name="Add person"
          about="One person, with their user type and group."
        />
        <AddChoice
          to="/admin/people/import"
          name="Import from a spreadsheet"
          about="Many people at once, from a file."
        />
      </div>
      <PopupActions />
    </Popup>
  );
}

/** What the right panel shows, from what the address says is chosen. */
function chosenIn(l: Loaded, search: URLSearchParams | string) {
  const sel = selectionOf(
    search,
    l.rows.map((r) => r.id),
    l.total,
  );
  const person = !sel.all && sel.ids.length <= 1 ? l.chosen : null;
  return { sel, person, count: person ? 1 : sel.count };
}

/** The panel is there only while someone is chosen or ticked: with nobody chosen the list has the whole width. */
function peoplePanel(l: Loaded, search: URLSearchParams): FramePanel | undefined {
  const { person, count } = chosenIn(l, search);
  if (!count) return undefined;
  return {
    label: count > 1 ? "People selected" : "Person",
    count: count || undefined,
    content: <PeoplePanel d={l} />,
    // On a phone a person comes up as a sheet; closing it lets go of them. Ticked rows wait for "Actions".
    sheet: {
      state: person ? "open" : count ? "ready" : "none",
      closeTo: `/admin/people${person ? withoutSelection(search.toString()) : `?${search}`}`,
    },
  };
}

// The top bar carries the page's name, how many people there are and its one main button; the right panel shows
// the person or people chosen in the list.
export const handle: FrameHandle<Loaded> = {
  title: "People",
  guides: ["ADM-PEO-HT-01", "ADM-PEO-HT-02", "ADM-PEO-HT-04", "ADM-PEO-HT-05"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countsLine(l) : null),
    actions: (l) => (l ? <AddPeople /> : null),
    panel: (l, at) => (l ? peoplePanel(l, at.search) : undefined),
  },
};

export function meta() {
  return [{ title: "People | Administration" }];
}

/** Ticking rows changes only the address's `sel`: the list is not fetched again for that. */
export const shouldRevalidate = selectionRevalidate;

const tabs = [
  { to: "/admin/people", label: "People" },
  { to: "/admin/people/settings", label: "People settings" },
];
const FILTERS = ["q", "welcome", "type", "group", "status", "field", "fop", "fval", "stand"] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user: me, actor, access } = await requireStaff(services, request, "people.manage");
  await recordAccess(services, actor, "access.list", "People", { what: "people" });
  const url = new URL(request.url);
  const filters = Object.fromEntries(FILTERS.map((k) => [k, url.searchParams.get(k) ?? ""]));
  // The words searched for are never in the address (ASVS 8.3.1): it carries them sealed for this sign-in, so the
  // host's request log and the browser's history hold no name. An address with them in plain text (an old link) is
  // sealed straight away.
  if (filters.q && !isSealedSearch(filters.q)) {
    url.searchParams.set("q", await sealSearch(services.secret, me.sessionId, filters.q));
    throw redirect(returnTo(url));
  }
  const searchText = filters.q ? await openSearch(services.secret, me.sessionId, filters.q) : "";
  const query = { ...filters, q: searchText };
  // Profile fields: only fields in use and not personal can be filtered on or shown as columns.
  const listable = activeFields(
    (await loadSettings(services.db, services.siteName)).profileFields.fields,
  ).filter((f) => !f.personal);
  if (!listable.some((f) => f.key === filters.field)) filters.field = "";
  const cols = [
    ...new Set([...url.searchParams.getAll("col"), ...(url.searchParams.get("cols") ?? "").split(",")]),
  ].filter((k) => listable.some((f) => f.key === k));
  const size = pageSize(url.searchParams.get("size"));
  const sort = peopleSort(url.searchParams.get("sort"));
  const now = new Date();
  const list = await listPeoplePage(
    services.db,
    access.custom,
    query,
    Number(url.searchParams.get("page") ?? 1),
    size,
    sort,
    now,
  );
  // The strip: where everyone the other filters leave stands. Deactivated people have no standing to show.
  const standings = filters.status === "deactivated" ? null : await peopleStandings(services.db, query, now);
  // The one person chosen, for the panel beside the list.
  const one = oneChosen(url.searchParams);
  const chosen = one ? await personGlance(services.db, access.custom, one, now) : null;
  const canGroups = access.permissions.includes("groups.manage");
  const groupList = await services.db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .orderBy(sql`lower(${groups.name})`)
    .limit(5000);
  const shownValues = cols.length
    ? await valuesOf(
        services.db,
        services.secret,
        list.rows.map((r) => r.id),
        listable,
        { personal: false },
      )
    : new Map();
  const [people] = (
    await services.db.execute(
      sql`select count(*)::int as everyone, count(*) filter (where coalesce(banned, false) = false)::int as active from "user"`,
    )
  ).rows as { everyone: number; active: number }[];
  return {
    ...list,
    everyone: Number(people?.everyone ?? 0),
    active: Number(people?.active ?? 0),
    rows: list.rows.map((r) => ({
      ...r,
      fields: Object.fromEntries(
        cols.map((k) => {
          const f = listable.find((x) => x.key === k) as FieldDef;
          return [k, showValue(f, shownValues.get(r.id)?.[k])];
        }),
      ),
    })),
    listable: listable.map((f) => ({ key: f.key, label: f.label })),
    requests: await openRequests(services.db),
    cols,
    size,
    sort,
    standings,
    chosen,
    filters,
    searchText,
    me: me.id,
    canGroups,
    addOpen: url.searchParams.get("add") === "1",
    groups: groupList,
    types: offeredUserTypes(access.custom, access.demoSite === true)
      .filter((t) => within(grantable(access), t.permissions))
      .map((t) => ({ key: t.key, label: t.label })),
    allTypes: allUserTypes(access.custom).map((t) => ({ key: t.key, label: t.label })),
  };
}

type Op = "welcome" | "group" | "type" | "deactivate" | "reactivate";
type Result =
  | {
      stage: "review";
      op: Op | "add";
      lines: string[];
      hidden: Record<string, string | string[]>;
      apply: string;
      again?: string;
    }
  | { stage: "sending"; batchId: string; count: number; message: string }
  | { stage: "saved"; message: string; changeId?: string }
  | { stage: "add-errors"; errors: Record<string, string>; values: Record<string, string> }
  | { stage: "error" | "undone"; message: string; ok?: boolean };

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user: me, actor, access } = await requireStaff(services, request, "people.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  // A search is sent in the request's body and comes back sealed in the list's address (ASVS 8.3.1).
  if (intent === "search") {
    // The search box and the Filters beside it are one form: every other field goes into the address as it is.
    const params = new URLSearchParams();
    for (const [k, v] of form.entries())
      if (k !== "intent" && k !== "q" && typeof v === "string" && v) params.append(k, v);
    const words = String(form.get("q") ?? "")
      .trim()
      .slice(0, 200);
    if (words) params.set("q", await sealSearch(services.secret, me.sessionId, words));
    throw redirect(`/admin/people${params.size ? `?${params}` : ""}`);
  }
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

  // ----- Add a person -----
  if (intent === "add-review" || intent === "add-apply") {
    const values = Object.fromEntries(
      ["name", "email", "role", "groupName", "welcome"].map((k) => [k, String(form.get(k) ?? "").trim()]),
    );
    const errors: Record<string, string> = {};
    const email = values.email?.toLowerCase() ?? "";
    if (!values.name) errors.name = "Enter the person's name.";
    if (!isEmailAddress(email)) errors.email = "Enter a valid email address, like name@example.com.";
    else if (
      (
        await services.db
          .select({ id: user.id })
          .from(user)
          .where(await emailIs(email))
          .limit(1)
      ).length
    )
      errors.email = `${email} already has an account.`;
    const role = values.role || "learner";
    if (
      !isUserType(role, access.custom) ||
      notOffered(access, role) !== null ||
      !within(grantable(access), userTypeOf(role, access.custom).permissions)
    )
      errors.role = "Choose a user type you're allowed to give.";
    let group: { id: string; name: string } | undefined;
    if (values.groupName) {
      if (!access.permissions.includes("groups.manage"))
        errors.groupName = "You can't put people into groups.";
      else {
        [group] = await services.db
          .select({ id: groups.id, name: groups.name })
          .from(groups)
          .where(sql`lower(${groups.name}) = lower(${values.groupName})`)
          .limit(1);
        if (!group) errors.groupName = `There is no group called ${values.groupName}.`;
      }
    }
    if (Object.keys(errors).length)
      return data<Result>({ stage: "add-errors", errors, values }, { status: 400 });
    if (intent === "add-review") {
      const lines = [
        `Add ${values.name} (${email}) as ${userTypeOf(role, access.custom).label}`,
        ...(group ? [`Put them in ${group.name}`] : []),
        values.welcome ? "Send them the welcome email" : "Don't send the welcome email yet",
      ];
      return data<Result>({
        stage: "review",
        op: "add",
        lines,
        hidden: {
          name: values.name ?? "",
          email,
          role,
          groupName: values.groupName ?? "",
          welcome: values.welcome ?? "",
        },
        apply: "Add person",
      });
    }
    const added = await addPerson(services.db, actor, { name: values.name ?? "", email, role }, access);
    if (!added.ok) return fail(added.message);
    const [created] = await services.db
      .select({ id: user.id })
      .from(user)
      .where(await emailIs(email));
    if (group && created)
      await applyMembership(services.db, actor, {
        add: [{ userId: created.id, groupId: group.id }],
        remove: [],
      });
    if (values.welcome && created) {
      const s = await sendWelcome(services.db, actor, [created.id], false);
      if (s.batchId)
        return data<Result>({ stage: "sending", batchId: s.batchId, count: s.count, message: added.message });
    }
    return data<Result>({ stage: "saved", message: added.message });
  }

  // ----- Bulk and row actions -----
  const op = String(form.get("op")) as Op;
  if (!["welcome", "group", "type", "deactivate", "reactivate"].includes(op)) return fail("Unknown request.");
  const selection = selectionFrom(form);
  // "All matching" carries the list's search sealed; it is opened only to find the people, and passed on sealed.
  const ids = await resolvePeople(
    services.db,
    selection.filters.q
      ? {
          ...selection,
          filters: {
            ...selection.filters,
            q: await openSearch(services.secret, me.sessionId, selection.filters.q),
          },
        }
      : selection,
  );
  if (ids.length === 0) return fail("Choose at least one person.");
  const hidden = { op, ...selectionHidden(selection) };
  const again = form.get("again") === "1";

  if (op === "welcome") {
    if (intent === "apply") {
      const s = await sendWelcome(services.db, actor, ids, again);
      if (!s.batchId) return fail("No one to send it to.");
      return data<Result>({ stage: "sending", batchId: s.batchId, count: s.count, message: "" });
    }
    const p = await previewWelcome(services.db, ids, false);
    const lines = [
      `Send the welcome email to ${plural(p.toSend, "person", "people")}`,
      ...(p.alreadySent
        ? [`Skipped: ${plural(p.alreadySent, "person has", "people have")} already been sent it`]
        : []),
      ...(p.deactivated ? [`Skipped: ${plural(p.deactivated, "person is", "people are")} deactivated`] : []),
    ];
    return data<Result>({
      stage: "review",
      op,
      lines,
      hidden,
      apply: "Send",
      again: p.alreadySent ? `Send again to the ${p.alreadySent} already sent it` : undefined,
    });
  }

  if (op === "group") {
    if (!access.permissions.includes("groups.manage")) return fail("You can't put people into groups.");
    const name = String(form.get("groupName") ?? "").trim();
    const [g] = name
      ? await services.db
          .select({ id: groups.id })
          .from(groups)
          .where(sql`lower(${groups.name}) = lower(${name})`)
          .limit(1)
      : [];
    if (!g) return fail(name ? `There is no group called ${name}.` : "Choose a group.");
    const change = { add: ids.map((userId) => ({ userId, groupId: g.id })), remove: [] };
    if (intent === "apply") {
      const r = await applyMembership(services.db, actor, change);
      return r.ok
        ? data<Result>({ stage: "saved", message: r.message, changeId: r.changeId })
        : fail(r.message);
    }
    const p = await previewMembership(services.db, change);
    if (!p.ok) return fail(p.message);
    return data<Result>({
      stage: "review",
      op,
      lines: p.lines,
      hidden: { ...hidden, groupName: name },
      apply: "Apply",
    });
  }

  const change: BulkChange =
    op === "type" ? { action: "type", role: String(form.get("role") ?? "") } : { action: op };
  const extra: Record<string, string> = op === "type" ? { role: String(form.get("role") ?? "") } : {};
  if (intent === "apply") {
    // Giving people a user type asks for fresh proof of who is doing it (ASVS 4.0.3 V4.3.3).
    if (op === "type") await requireFreshProof(services, request, "/admin/people");
    const r = await applyBulkPeople(services.db, actor, access, ids, change);
    return r.ok
      ? data<Result>({ stage: "saved", message: r.message, changeId: r.changeId })
      : fail(r.message);
  }
  const p = await previewBulkPeople(services.db, actor, access, ids, change);
  if (!p.ok) return fail(p.message);
  return data<Result>({
    stage: "review",
    op,
    lines: p.lines,
    hidden: { ...hidden, ...extra },
    apply: "Apply",
  });
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
});
const shortDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : "");

type Row = Loaded["rows"][number];
type Chosen = NonNullable<Loaded["chosen"]>;

/** Where a person stands, in the words the strip, the rows and the panel all use. */
const STANDING: Record<
  Standing,
  { label: string; tone: StripSegment["tone"]; tag: "ok" | "warn" | "bad" | "plain" }
> = {
  "up-to-date": { label: "Up to date", tone: "ok", tag: "ok" },
  "not-started": { label: "Not started", tone: "mid", tag: "plain" },
  behind: { label: "Behind", tone: "warn", tag: "warn" },
  "not-signed-in": { label: "Not signed in yet", tone: "faint", tag: "plain" },
  deactivated: { label: "Deactivated", tone: "off", tag: "plain" },
};

function StandingMark({ standing }: { standing: Standing }) {
  return <Tag tone={STANDING[standing].tag}>{STANDING[standing].label}</Tag>;
}

function WelcomeMark({ p }: { p: Pick<Row, "welcome" | "invitedAt"> }) {
  return p.welcome === "deactivated" ? (
    <span className="k-dim">–</span>
  ) : p.welcome === "signed-in" ? (
    <Tag tone="ok">Signed in</Tag>
  ) : p.welcome === "sending" ? (
    <Tag tone="accent">Sending</Tag>
  ) : p.welcome === "invited" && p.invitedAt ? (
    <Tag tone="warn">Invited {shortDate(p.invitedAt)}</Tag>
  ) : (
    <Tag>Not invited</Tag>
  );
}

/** Every action People has for the rows chosen. For one person, only the ones that fit them. */
function actionsFor(d: Loaded, person?: Chosen): ListAction[] {
  return [
    ...(person?.welcome === "deactivated"
      ? []
      : [{ key: "welcome", label: "Send welcome email", icon: "mail" } as const]),
    ...(d.canGroups
      ? [
          {
            key: "group",
            label: "Add to group",
            icon: "plus",
            choice: { label: "Group", name: "groupName", list: "group-names" },
          } as const,
        ]
      : []),
    {
      key: "type",
      label: "Change user type",
      icon: "key",
      choice: {
        label: "New user type",
        name: "role",
        options: d.types.map((t) => ({ value: t.key, label: t.label })),
      },
    },
    ...(person?.welcome === "deactivated"
      ? []
      : [{ key: "deactivate", label: "Deactivate", icon: "lock" } as const]),
    ...(person && person.welcome !== "deactivated"
      ? []
      : [{ key: "reactivate", label: "Reactivate", icon: "tick" } as const]),
    { key: "export", label: "Export", icon: "download", download: "/admin/people/export" },
  ];
}

/** The second button at the foot of a person's panel: the one thing most worth doing for them now. */
function NextStep({ person }: { person: Chosen }) {
  const fetcher = useFetcher({ key: LIST_ACTION });
  const op =
    person.welcome === "deactivated" ? "reactivate" : person.welcome !== "signed-in" ? "welcome" : null;
  if (!op)
    return (
      <a href={`mailto:${person.email}`} className="k-btn k-btn-alt">
        Email<span className="sr-only"> {person.name}</span>
      </a>
    );
  return (
    <fetcher.Form method="post" action="/admin/people">
      <input type="hidden" name="intent" value="review" />
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="id" value={person.id} />
      <button type="submit" className="k-btn k-btn-alt" disabled={fetcher.state !== "idle"}>
        {op === "reactivate" ? "Reactivate" : "Send welcome"}
        <span className="sr-only">
          {op === "welcome" ? " email to" : ""} {person.name}
        </span>
      </button>
    </fetcher.Form>
  );
}

/**
 * The right panel: the person chosen in the list (who they are, where they stand, their courses with what is
 * late, and their actions), or, with several rows ticked, the actions for all of them. The frame draws it from the
 * page's handle, outside the page itself, so it reads what is chosen from the address.
 */
function PeoplePanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const { sel, person } = chosenIn(d, location.search);
  const filters = Object.fromEntries(Object.entries(d.filters).filter(([, v]) => v));
  const pageIds = d.rows.map((r) => r.id);

  if (person)
    return (
      <PanelBody
        foot={
          <>
            <Link to={`/admin/people/${person.id}`} className="k-btn k-btn-pri">
              Open full page
            </Link>
            <NextStep person={person} />
          </>
        }
      >
        <ListCheck action="/admin/people" />
        <div className="k-sp-h">
          <Avatar name={person.name} />
          <div className="min-w-0">
            <h3>
              {person.name}
              {person.id === d.me ? " (you)" : ""}
            </h3>
            <p>{person.email}</p>
          </div>
        </div>
        <PanelFacts
          facts={[
            { name: "Status", value: <StandingMark standing={person.standing} /> },
            { name: "User type", value: person.typeLabel },
            {
              name: "Groups",
              value:
                person.groups.length === 0 ? (
                  <span className="k-dim">
                    <Term text={"No group"} />
                  </span>
                ) : (
                  person.groups.map((g, i) => (
                    <span key={g.id}>
                      {i > 0 ? ", " : ""}
                      {d.canGroups ? <Link to={`/admin/groups/${g.id}`}>{g.name}</Link> : g.name}
                    </span>
                  ))
                ),
            },
            {
              name: "Last signed in",
              value: person.lastSignedInAt ? (
                shortDate(person.lastSignedInAt)
              ) : (
                <span className="k-dim">Never</span>
              ),
            },
            { name: "Welcome email", value: <WelcomeMark p={person} /> },
          ]}
        />
        <h4 className="k-sp-cap">Courses</h4>
        {person.courseList.length === 0 ? (
          <p className="mx-3 text-(--ink2)">Not on any course.</p>
        ) : (
          <ul className="k-sp-rows">
            {person.courseList.map((c) => (
              <li key={c.id}>
                <div className="min-w-0">
                  {c.title}
                  <small>
                    {c.status === "Complete"
                      ? "Finished"
                      : c.daysLate
                        ? `Was due ${shortDate(c.due)}`
                        : c.status === "Not started"
                          ? `Not started${c.due ? `, due ${shortDate(c.due)}` : ""}`
                          : `${c.percent}% done${c.due ? `, due ${shortDate(c.due)}` : ""}`}
                  </small>
                </div>
                {c.daysLate ? (
                  <span className="late">
                    {c.daysLate} {c.daysLate === 1 ? "day" : "days"} late
                  </span>
                ) : c.status === "Complete" ? (
                  <em>
                    <KIcon name="tick" size={16} />
                    <span className="sr-only">Done</span>
                  </em>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <section aria-label="Actions">
          <h4 className="k-sp-cap">Actions</h4>
          <ListActions
            action="/admin/people"
            ids={[person.id]}
            all={false}
            filters={filters}
            actions={actionsFor(d, person)}
          />
        </section>
      </PanelBody>
    );

  if (sel.count > 0)
    return (
      <PanelBody>
        <ListCheck action="/admin/people" />
        <SelectedPanel noun="people" pageIds={pageIds} total={d.total}>
          {({ ids, all }) => (
            <>
              <ListActions
                action="/admin/people"
                ids={ids}
                all={all}
                filters={filters}
                actions={actionsFor(d)}
              />
              <p className="k-sp-note">
                What you choose applies to everyone selected. You are shown who is affected before anything
                changes, and you can undo it afterwards.
              </p>
            </>
          )}
        </SelectedPanel>
      </PanelBody>
    );

  return (
    <PanelBody>
      <ListCheck action="/admin/people" />
      <p className="k-sp-none">Choose someone to see them here. Tick several to act on them together.</p>
    </PanelBody>
  );
}

export default function People({ loaderData }: Route.ComponentProps) {
  const sent = useActionData<typeof action>() as Result | undefined;
  // Actions on the people chosen are sent from the panel; what happened is said here, above the list.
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
  const addValues = result?.stage === "add-errors" ? result.values : {};
  const addErrors = result?.stage === "add-errors" ? result.errors : {};
  const withoutAdd = `/admin/people${withoutSelection(location.search, { add: "" })}`;

  // Choosing a person opens the panel if it was folded away; on a tablet it slides over the list.
  const chosenId = d.chosen?.id ?? "";
  useEffect(() => {
    if (chosenId) openFramePanel();
  }, [chosenId]);

  const columns: ListColumn<Row>[] = [
    {
      header: "Name",
      main: true,
      sort: "name",
      cell: (p) => <Avatar name={p.name} />,
      after: (p) => (p.id === d.me ? " (you)" : null),
    },
    {
      header: "Groups",
      wide: true,
      cell: (p) =>
        p.groups.length === 0 ? (
          <span className="k-dim">
            <Term text={"No group"} />
          </span>
        ) : (
          p.groups.map((g, i) => (
            <span key={g.id}>
              {i > 0 ? ", " : ""}
              {d.canGroups ? <Link to={`/admin/groups/${g.id}`}>{g.name}</Link> : g.name}
            </span>
          ))
        ),
    },
    { header: "User type", sort: "type", cell: (p) => p.typeLabel },
    {
      header: "Courses",
      sort: "courses",
      num: true,
      cell: (p) =>
        p.courses ? <Progress done={p.coursesDone} of={p.courses} /> : <span className="k-dim">None</span>,
    },
    { header: "Status", sort: "status", keep: true, cell: (p) => <StandingMark standing={p.standing} /> },
    { header: "Welcome email", wide: true, cell: (p) => <WelcomeMark p={p} /> },
    {
      header: "Last signed in",
      sort: "last",
      num: true,
      cell: (p) => (p.lastSignedInAt ? shortDate(p.lastSignedInAt) : <span className="k-dim">Never</span>),
    },
    ...d.cols.map((k) => ({
      header: d.listable.find((f) => f.key === k)?.label ?? "",
      cell: (p: Row) => p.fields[k] || <span className="k-dim">Empty</span>,
    })),
  ];
  // The other filters sit behind "Filters"; it says how many are in use.
  const extra = ["welcome", "type", "group", "field"].filter((k) => d.filters[k]).length + d.cols.length;
  const filtered = extra > 0 || Boolean(d.filters.q || d.filters.status || d.filters.stand);
  const statusLink = (status: string) =>
    `/admin/people${withoutSelection(location.search, { status, page: "", add: "" })}`;
  const sortValue = `${d.sort.down ? "-" : ""}${d.sort.by}`;
  // What the address goes on holding when the strip or the search asks for the list again.
  const kept = { size: String(d.size), sort: sortValue === "name" ? "" : sortValue };
  const segments: StripSegment[] = d.standings
    ? (["up-to-date", "not-started", "behind", "not-signed-in", "deactivated"] as const)
        .filter((k) => k !== "deactivated" || (d.filters.status === "all" && (d.standings?.[k] ?? 0) > 0))
        .map((k) => ({
          key: k,
          label: STANDING[k].label,
          tone: STANDING[k].tone,
          count: d.standings?.[k] ?? 0,
        }))
    : [];
  const standing = segments.reduce((n, s) => n + s.count, 0);

  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name, its counts and its main button are here instead. */}
        <div className="k-phead">
          <h1>People</h1>
          <p className="k-lead">{countsLine(d)}</p>
          <div className="k-pacts k-pfoot">
            <AddPeople />
          </div>
        </div>

        {d.addOpen && (
          <section aria-labelledby="add-heading" className={`${card} space-y-4`}>
            <h2 id="add-heading" className="k-ct">
              Add a person
            </h2>
            {/* Starts empty again once someone is added (the count changes). */}
            <Form key={d.total} method="post" className="space-y-4" noValidate>
              <input type="hidden" name="intent" value="add-review" />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {(
                  [
                    ["name", "Name", "text"],
                    ["email", "Email address", "email"],
                  ] as const
                ).map(([name, label, type]) => (
                  <div key={name} className="space-y-1">
                    <div className="flex items-center gap-1">
                      <label htmlFor={`add-${name}`} className="k-label">
                        {label}
                      </label>
                      {name === "email" && <HelpHint id="people.add-email" />}
                    </div>
                    <input
                      id={`add-${name}`}
                      name={name}
                      type={type}
                      defaultValue={addValues[name] ?? ""}
                      aria-invalid={addErrors[name] ? true : undefined}
                      aria-describedby={addErrors[name] ? `add-${name}-error` : undefined}
                      className={input}
                    />
                    {addErrors[name] && (
                      <p id={`add-${name}-error`} className="k-err">
                        {addErrors[name]}
                      </p>
                    )}
                  </div>
                ))}
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <label htmlFor="add-role" className="k-label">
                      User type
                    </label>
                    <HelpHint id="people.add-user-type" />
                  </div>
                  <select
                    id="add-role"
                    name="role"
                    defaultValue={addValues.role || "learner"}
                    className="k-select"
                  >
                    {d.types.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  {addErrors.role && <p className="k-err">{addErrors.role}</p>}
                </div>
                {d.canGroups && (
                  <div className="space-y-1">
                    <label htmlFor="add-groupName" className="k-label">
                      <Term text={"Group (optional)"} />
                    </label>
                    <input
                      id="add-groupName"
                      name="groupName"
                      list="group-names"
                      autoComplete="off"
                      defaultValue={addValues.groupName ?? ""}
                      aria-invalid={addErrors.groupName ? true : undefined}
                      aria-describedby={addErrors.groupName ? "add-groupName-error" : undefined}
                      className={input}
                    />
                    {addErrors.groupName && (
                      <p id="add-groupName-error" className="k-err">
                        {addErrors.groupName}
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1">
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    name="welcome"
                    value="1"
                    defaultChecked={result?.stage === "add-errors" ? Boolean(addValues.welcome) : true}
                    className="k-check"
                  />
                  Send them the welcome email
                </label>
                <HelpHint id="people.add-welcome" />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={secondaryButton} disabled={busy}>
                  Review
                </button>
                <Link to={withoutAdd} className={`${secondaryButton} no-underline`}>
                  Cancel
                </Link>
              </div>
            </Form>
          </section>
        )}

        {result?.stage === "review" && (
          <ReviewPanel
            lines={result.lines}
            hidden={result.hidden}
            intent={result.op === "add" ? "add-apply" : "apply"}
            applyLabel={result.apply}
            cancelTo={here}
            busy={busy}
            again={result.again ? { label: result.again } : undefined}
          />
        )}
        {result?.stage === "sending" && (
          <>
            {result.message && <p>{result.message}</p>}
            <SendingProgress batchId={result.batchId} what="the welcome email" />
          </>
        )}
        {result?.stage === "saved" && (
          <div className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3">
            <p role="status">
              {result.message}
              {result.changeId ? " Listed in the change history." : ""}
            </p>
            {result.changeId && (
              <fetcher.Form method="post" action="/admin/people">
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

        <DeletionNotice requests={d.requests} />
      </div>
      <datalist id="group-names">
        {d.groups.map((g) => (
          <option key={g.id} value={g.name} />
        ))}
      </datalist>

      {d.standings && (
        <StandingStrip
          figure={standing}
          noun={standing === 1 ? "person" : "people"}
          name="Where everyone stands"
          param="stand"
          chosen={d.filters.stand ?? ""}
          segments={segments}
          keep={{
            ...kept,
            ...Object.fromEntries(Object.entries(d.filters).filter(([k]) => k !== "stand")),
            col: d.cols,
          }}
        />
      )}

      <Form method="post" role="search" aria-label="Find people" className="k-ltools" preventScrollReset>
        <input type="hidden" name="intent" value="search" />
        <input type="hidden" name="size" value={d.size} />
        <input type="hidden" name="status" value={d.filters.status ?? ""} />
        {kept.sort && <input type="hidden" name="sort" value={kept.sort} />}
        {d.filters.stand && <input type="hidden" name="stand" value={d.filters.stand} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search by name or email</span>
          <input id="q" name="q" type="search" defaultValue={d.searchText} placeholder="Search people" />
        </label>
        <ShowLinks
          options={(
            [
              ["all", "All"],
              ["", "Active"],
              ["deactivated", "Deactivated"],
            ] as const
          ).map(([value, label]) => ({
            label,
            to: statusLink(value),
            current: (d.filters.status ?? "") === value,
          }))}
        />
        <HelpHint id="people.status" />
        <Popup
          label={
            <>
              <KIcon name="filter" size={16} className="mr-2" />
              Filters{extra ? ` (${extra})` : ""}
            </>
          }
          openerClassName="k-chip"
          title="Filter the people"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                [
                  "welcome",
                  "Welcome email",
                  [
                    ["", "Any"],
                    ["none", "Not invited"],
                    ["invited", "Invited, not signed in"],
                    ["signed-in", "Signed in"],
                  ],
                ],
                ["type", "User type", [["", "Any"], ...d.allTypes.map((t) => [t.key, t.label])]],
                [
                  "group",
                  "Group",
                  [["", "Any"], ["none", "No group"], ...d.groups.slice(0, 300).map((g) => [g.id, g.name])],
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
                  className={selectClass}
                >
                  {options.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {d.listable.length > 0 && <FieldFilter d={d} />}
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri">
              Show
            </button>
          </PopupActions>
        </Popup>
        <span className="flex-1" />
        <ViewTabs title="People" tabs={tabs} />
      </Form>

      <SelectTable
        caption="People"
        one="person"
        rows={d.rows}
        total={d.total}
        columns={columns}
        sort={d.sort}
        second={(p) =>
          `${p.groups.map((g) => g.name).join(", ") || p.typeLabel} · ${
            p.courses ? `${p.coursesDone} of ${p.courses} courses` : "no courses"
          }`
        }
        empty={
          filtered ? (
            <>
              <span>Nobody matches.</span>
              <Link to={`/admin/people?size=${d.size}`} className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <EmptyState
              icon="people"
              title="Nobody here yet"
              line="Everyone you add or import is listed here, with where each person stands on their courses."
              action={{ label: "Import from a spreadsheet", to: "/admin/people/import" }}
            />
          )
        }
        footer={
          <Pager
            page={d.page}
            pages={d.pages}
            total={d.total}
            size={d.size}
            noun="people"
            one="person"
            storageKey="oslms.size.people"
            inCard
          />
        }
      />
    </div>
  );
}

const selectClass = "k-select";

/** Filter by a profile field, and choose fields to show as columns. */
function FieldFilter({ d }: { d: Route.ComponentProps["loaderData"] }) {
  return (
    <>
      <div className="space-y-1">
        <label htmlFor="filter-field" className="k-label">
          Profile field
        </label>
        <select id="filter-field" name="field" defaultValue={d.filters.field ?? ""} className={selectClass}>
          <option value="">Any</option>
          {d.listable.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="filter-fop" className="k-label">
          Condition
        </label>
        <select id="filter-fop" name="fop" defaultValue={d.filters.fop || "filled"} className={selectClass}>
          <option value="filled">is filled in</option>
          <option value="empty">is empty</option>
          <option value="equals">equals</option>
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="filter-fval" className="k-label">
          Value
        </label>
        <input id="filter-fval" name="fval" defaultValue={d.filters.fval ?? ""} className={input} />
      </div>
      <fieldset className="col-span-full">
        <legend className="k-label">Columns: profile fields to show</legend>
        <div className="flex flex-wrap gap-x-5">
          {d.listable.map((f) => (
            <label key={f.key} className="flex min-h-10 items-center gap-2">
              <input
                type="checkbox"
                name="col"
                value={f.key}
                defaultChecked={d.cols.includes(f.key)}
                className="k-check"
              />
              {f.label}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
