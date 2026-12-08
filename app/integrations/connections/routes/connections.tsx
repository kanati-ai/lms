import { useState } from "react";
import { data, Form, Link, useLocation, useNavigation } from "react-router";
import { CardHead, KIcon, PhoneHead, SetRow, Tag } from "~/components/kanati";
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
import { menuPermission } from "~/config/admin-menu";
import {
  CONNECTION_PERMISSIONS,
  type ConnectionPermission,
  dayFrom,
  KEY_MAX_DAYS,
  KEY_SUGGESTED_DAYS,
} from "~/integrations/connections/model";
import {
  type CallRow,
  type ConnectionInput,
  coursesToChoose,
  createConnection,
  listConnections,
  recentCalls,
  replaceKey,
  revokeConnection,
  updateConnection,
} from "~/integrations/connections/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { Address, CopyButton, ListAdd, ListEmpty, whenInWords } from "~/integrations/page-parts";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortRows } from "~/lib/list-sort";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/connections";

/**
 * Settings, Integrations, Let other systems in (decisions 43 and 47): other systems that enrol people through the
 * site's API. An administrator makes a connection, chooses what it may do and on which courses, and gets its key
 * once. Keys can be given an expiry date, replaced and revoked. The connections are a list on the list pattern
 * (docs/features/next-gen-look.md, "The list pages"): choosing one shows in the panel beside the list what it may
 * do, when it was last used and its recent calls, with its actions.
 */

const TITLE = "Let other systems in";
const SUB = "Integrations · Sharing information";

/** Make a connection: the page's one main button, above the list, which opens the form there. */
function MakeButton() {
  const location = useLocation();
  return (
    <Link
      to={`/admin/integrations/connections${withoutSelection(location.search, { add: "1", edit: "" })}`}
      className="k-btn k-btn-pri"
      preventScrollReset
    >
      <KIcon name="plus" size={16} />
      Make a connection
    </Link>
  );
}

export const handle: FrameHandle<Route.ComponentProps["loaderData"]> = {
  title: TITLE,
  guides: ["ADM-INT-HT-03"],
  frame: {
    title: "heading",
    sub: () => SUB,
    // The page's add button is inside the page, beside its list, not in the top bar (ListAdd).
    trail: () => integrationsTrail(),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Connection",
            path: "/admin/integrations/connections",
            search: at.search,
            exists: (id) => l.connections.some((c) => c.id === id),
            content: <ConnectionPanel l={l} />,
          })
        : undefined,
  },
};

/** Choosing a connection never fetches the list again: the panel reads it from the rows already here. */
export const shouldRevalidate = rowsRevalidate;

export function meta() {
  return [{ title: `${TITLE} | Integrations | Administration` }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, menuPermission("/admin/integrations/connections"));
  const list = await listConnections(services.db);
  const calls = await recentCalls(
    services.db,
    list.map((c) => c.id),
  );
  const courseList = await coursesToChoose(services.db);
  const params = new URL(request.url).searchParams;
  const sort = listSort(params.get("sort"), ["name", "state", "last"], { by: "name", down: false });
  const rows = list.map((c) => ({
    id: c.id,
    name: c.name,
    keyPrefix: c.keyPrefix,
    permissions: c.permissions,
    courseIds: c.courseIds,
    state: c.state,
    expiresAt: c.expiresAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
    keyMadeAt: c.keyMadeAt.toISOString(),
    lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
    revokedAt: c.revokedAt?.toISOString() ?? null,
    calls: calls.get(c.id) ?? [],
  }));
  return {
    apiAddress: new URL("/api/v1/", services.baseURL).href,
    courses: courseList,
    sort,
    adding: params.get("add") === "1",
    editing: params.get("edit") ?? "",
    connections: sortRows(rows, sort, {
      name: (c) => c.name,
      state: (c) => ["active", "expired", "revoked"].indexOf(c.state),
      last: (c) => c.lastUsedAt,
    }),
  };
}

type Result =
  | { kind: "key"; ok: true; name: string; key: string; message: string }
  | { kind: "message"; ok: boolean; message: string; id?: string };

function inputFrom(form: FormData): ConnectionInput {
  return {
    name: String(form.get("name") ?? ""),
    permissions: form.getAll("permission").map(String),
    courses: form.get("scope") === "chosen" ? form.getAll("courseId").map(String) : "all",
    expires: String(form.get("expires") ?? ""),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor } = await requireStaff(services, request, menuPermission("/admin/integrations/connections"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = String(form.get("id") ?? "");
  const fail = (message: string) =>
    data<Result>({ kind: "message", ok: false, message, id }, { status: 400 });
  // A key that lets another system act on the site is made or replaced only with fresh proof of who is doing it
  // (ASVS 4.0.3 V4.3.3).
  if (intent === "create" || intent === "replace")
    await requireFreshProof(services, request, new URL(request.url).pathname);
  if (intent === "create") {
    const r = await createConnection(services.db, actor, inputFrom(form));
    if (!r.ok) return fail(r.message);
    return data<Result>({
      kind: "key",
      ok: true,
      name: String(form.get("name") ?? "").trim(),
      key: r.key,
      message: r.message,
    });
  }
  if (intent === "change") {
    const r = await updateConnection(services.db, actor, id, inputFrom(form));
    return r.ok ? data<Result>({ kind: "message", ok: true, message: r.message, id }) : fail(r.message);
  }
  if (intent === "replace") {
    const r = await replaceKey(services.db, actor, id);
    if (!r.ok) return fail(r.message);
    return data<Result>({ kind: "key", ok: true, name: r.name, key: r.key, message: r.message });
  }
  if (intent === "revoke") {
    const r = await revokeConnection(services.db, actor, id);
    return r.ok ? data<Result>({ kind: "message", ok: true, message: r.message, id }) : fail(r.message);
  }
  return fail("Unknown action.");
}

/** A date and time in words, as the rest of the site writes them: "20 November 2026 at 15:47". */
const when = (iso: string | null, never = "Never") => whenInWords(iso, never);

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Europe/London",
      })
    : "";

const STATE = {
  active: { label: "Working", tone: "ok" },
  expired: { label: "Expired", tone: "warn" },
  revoked: { label: "Revoked", tone: "plain" },
} as const;

type Loaded = Route.ComponentProps["loaderData"];
type ConnectionView = Loaded["connections"][number];

function CopyKey({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="k-btn k-btn-alt k-btn-sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        Copy the key
      </button>
      <span role="status" className="k-em2">
        {copied ? "Copied" : ""}
      </span>
    </span>
  );
}

/** The fields a connection has, for making one and for changing one. */
function ConnectionFields({
  prefix,
  courses: list,
  current,
}: {
  prefix: string;
  courses: Loaded["courses"];
  current?: ConnectionView;
}) {
  const [scope, setScope] = useState<"all" | "chosen">(current?.courseIds ? "chosen" : "all");
  const chosen = new Set(current?.courseIds ?? []);
  return (
    <>
      <SetRow label="Name" htmlFor={`${prefix}-name`} hint="Such as the system it's for">
        <input
          id={`${prefix}-name`}
          name="name"
          required
          maxLength={100}
          defaultValue={current?.name}
          autoComplete="off"
          className="k-field"
        />
      </SetRow>
      <fieldset className="k-set">
        <legend className="sr-only">What it may do</legend>
        <div className="k-set-t">
          <span aria-hidden="true">What it may do</span>
        </div>
        <div className="k-set-c">
          {(Object.keys(CONNECTION_PERMISSIONS) as ConnectionPermission[]).map((p) => (
            <label key={p} className="flex min-h-11 items-start gap-3 py-1">
              <input
                type="checkbox"
                name="permission"
                value={p}
                defaultChecked={
                  current ? current.permissions.includes(p) : CONNECTION_PERMISSIONS[p].byDefault
                }
                className="k-check mt-0.5"
              />
              <span>
                {CONNECTION_PERMISSIONS[p].label}
                <span className="k-set-d block">{CONNECTION_PERMISSIONS[p].about}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="k-set">
        <legend className="sr-only">Courses</legend>
        <div className="k-set-t">
          <span aria-hidden="true">Courses</span>
        </div>
        <div className="k-set-c">
          {(
            [
              ["all", "Every published course"],
              ["chosen", "Only the courses I choose"],
            ] as const
          ).map(([v, label]) => (
            <label key={v} className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="scope"
                value={v}
                checked={scope === v}
                onChange={() => setScope(v)}
                className="h-5 w-5 accent-(--accf)"
              />
              {label}
            </label>
          ))}
          {scope === "chosen" && (
            <div className="mt-1 max-h-64 overflow-y-auto rounded-xl bg-(--fill) px-3 py-1">
              {list.length === 0 ? (
                <p className="k-em2 py-2">There are no courses yet.</p>
              ) : (
                list.map((c) => (
                  <label key={c.id} className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      name="courseId"
                      value={c.id}
                      defaultChecked={chosen.has(c.id)}
                      className="k-check"
                    />
                    <span>
                      {c.title}
                      {c.published ? "" : " (not published yet)"}
                    </span>
                  </label>
                ))
              )}
            </div>
          )}
        </div>
      </fieldset>
      <SetRow
        label="Key expires"
        htmlFor={`${prefix}-expires`}
        hint="The key stops working at the end of this day, at most two years from today. Replace it before then."
      >
        <input
          id={`${prefix}-expires`}
          name="expires"
          type="date"
          required
          min={dayFrom(1)}
          max={dayFrom(KEY_MAX_DAYS)}
          defaultValue={current?.expiresAt?.slice(0, 10) ?? dayFrom(KEY_SUGGESTED_DAYS)}
          className="k-field"
        />
      </SetRow>
    </>
  );
}

function CallLog({ name, calls }: { name: string; calls: CallRow[] }) {
  if (calls.length === 0) return <p className="k-em2">No calls yet.</p>;
  return (
    // In the panel the calls are wider than the panel, so they scroll sideways: the keyboard can reach and scroll them.
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a part that scrolls must take focus to be scrolled by keyboard
    <section className="overflow-x-auto" tabIndex={0} aria-label={`Recent calls from ${name}`}>
      <table className="k-table">
        <caption className="sr-only">Recent calls from {name}, newest first</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Request</th>
            <th scope="col">Answer</th>
            <th scope="col">What happened</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((c) => (
            <tr key={`${c.at}${c.path}${c.status}`}>
              <td>{when(c.at)}</td>
              <td>
                <code>
                  {c.method} {c.path}
                </code>
              </td>
              <td>{c.status}</td>
              <td>{c.outcome}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const PAGE = "/admin/integrations/connections";

const mayDo = (c: ConnectionView, courseName: Map<string, string>) =>
  `${c.permissions
    .filter((p): p is ConnectionPermission => p in CONNECTION_PERMISSIONS)
    .map((p) => CONNECTION_PERMISSIONS[p].label)
    .join(", ")} · ${
    c.courseIds
      ? `Only: ${c.courseIds.map((id) => courseName.get(id) ?? "a course no longer available").join(", ")}`
      : "Every published course"
  }`;

function StateMark({ c }: { c: ConnectionView }) {
  return (
    <Tag tone={STATE[c.state].tone} dot>
      {STATE[c.state].label}
      {c.state === "revoked" ? ` ${day(c.revokedAt)}` : ""}
    </Tag>
  );
}

/**
 * The connection chosen in the list, in the panel beside it: its key, what it may do, when it was last used and its
 * recent calls, with Change, Replace the key and Revoke, each of which asks first where it can't be undone. The
 * frame draws the panel outside the page, so its forms are sent to the page's own address, keeping what is chosen.
 */
function ConnectionPanel({ l }: { l: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const c = l.connections.find((x) => x.id === oneChosen(location.search));
  if (!c)
    return (
      <PanelBody>
        <PanelNone>
          {l.connections.length
            ? "Choose a connection in the list to see what it may do, when it was last used and its recent calls."
            : "Once you make a connection, choose it in the list to see it here."}
        </PanelNone>
      </PanelBody>
    );
  const courseName = new Map(l.courses.map((x) => [x.id, x.title]));
  const to = `${PAGE}${location.search}`;
  const live = c.state !== "revoked";
  return (
    <div className="contents" data-connection={c.name}>
      <PanelBody
        foot={
          live ? (
            <Link
              to={`${PAGE}${withoutSelection(location.search, { edit: c.id, add: "", sel: c.id })}`}
              className="k-btn k-btn-pri"
              preventScrollReset
            >
              Change {c.name}
            </Link>
          ) : undefined
        }
      >
        <PanelHead title={c.name} sub={<StateMark c={c} />} />
        <PanelText>
          <p className="k-em2" data-key-line="">
            The key starting <code>{c.keyPrefix}…</code> was made on {day(c.keyMadeAt)}.{" "}
            {c.state === "revoked"
              ? `It was revoked on ${day(c.revokedAt)} and no longer works.`
              : c.expiresAt
                ? c.state === "expired"
                  ? `It stopped working at the end of ${day(c.expiresAt)}.`
                  : `It stops working at the end of ${day(c.expiresAt)}.`
                : "It has no expiry date."}{" "}
            {c.lastUsedAt ? `It was last used on ${when(c.lastUsedAt)}.` : "It hasn't been used yet."}
          </p>
          <p className="k-em2">{mayDo(c, courseName)}</p>
        </PanelText>
        <PanelFacts
          facts={[
            { name: "Made", value: day(c.createdAt) },
            { name: "Last used", value: when(c.lastUsedAt) },
            // A revoked key no longer works, so when it would have expired is beside the point.
            ...(c.state === "revoked"
              ? [{ name: "Revoked", value: day(c.revokedAt) }]
              : [
                  { name: "Key expires", value: c.expiresAt ? `At the end of ${day(c.expiresAt)}` : "Never" },
                ]),
          ]}
        />
        {live && (
          <section aria-label="Actions">
            <h4 className="k-sp-cap">Actions</h4>
            <div className="k-bulk">
              <AskFirst
                label={
                  <>
                    <KIcon name="key" size={16} />
                    Replace the key<span className="sr-only"> for {c.name}</span>
                  </>
                }
                openerClassName="k-bi"
                disabled={busy}
                title={`Replace ${c.name}'s key?`}
                says="The current key stops working straight away, so the other system needs the new one. The new key is shown once."
                confirm="Replace the key"
                fields={{ intent: "replace", id: c.id }}
                action={to}
                preventScrollReset
              />
              <AskFirst
                label={
                  <>
                    <KIcon name="lock" size={16} />
                    Revoke<span className="sr-only"> {c.name}</span>
                  </>
                }
                openerClassName="k-bi out"
                disabled={busy}
                title={`Revoke ${c.name}?`}
                says="Its key stops working straight away and can't be restarted; you would make a new connection. People it enrolled stay enrolled."
                confirm="Revoke"
                fields={{ intent: "revoke", id: c.id }}
                action={to}
                preventScrollReset
              />
            </div>
          </section>
        )}
        <details className="k-sp-more">
          <summary>
            <KIcon name="chev" size={16} />
            Recent calls ({c.calls.length})
          </summary>
          <div className="mx-3">
            <CallLog name={c.name} calls={c.calls} />
          </div>
        </details>
      </PanelBody>
    </div>
  );
}

export default function ConnectionsPage({ loaderData, actionData }: Route.ComponentProps) {
  const l = loaderData;
  const { apiAddress, courses: courseList, connections } = l;
  const r = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  const courseName = new Map(courseList.map((c) => [c.id, c.title]));
  useOpenWhenChosen(oneChosen(location.search) || null);
  const editing = l.editing ? connections.find((c) => c.id === l.editing) : undefined;
  const changed = r?.kind === "message" && r.ok && r.id === editing?.id;
  const listUrl = `${PAGE}${withoutSelection(location.search, { add: "", edit: "" })}`;
  const columns: ListColumn<ConnectionView>[] = [
    { header: "Name", main: true, sort: "name", cell: () => null },
    { header: "What it may do", wide: true, cell: (c) => mayDo(c, courseName) },
    { header: "Key", wide: true, cell: (c) => <code>{c.keyPrefix}…</code> },
    { header: "Last used", sort: "last", num: true, cell: (c) => when(c.lastUsedAt) },
    { header: "State", sort: "state", keep: true, cell: (c) => <StateMark c={c} /> },
  ];
  return (
    <div className="k-page k-lp" data-connections-tab="">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name and its line are here instead. */}
        <PhoneHead title={TITLE} sub={SUB} />
        <p className="k-cs max-w-[75ch]">
          A connection lets another system, such as your online shop or HR system, enrol people on courses
          here. It uses the site's API (the address other systems send their requests to) at{" "}
          <Address url={apiAddress} /> with a key of its own. People who don't have an account get one, and
          each new enrolment emails the person a sign-in link. Every change here is recorded in the audit log.
        </p>
        {connections.length > 0 && !l.adding && (
          <ListAdd
            says={`${connections.length === 1 ? "1 connection" : `${connections.length} connections`}. Choose one to see what it may do and its recent calls, or to replace or revoke its key.`}
          >
            <MakeButton />
          </ListAdd>
        )}

        {r?.kind === "key" ? (
          <div role="status" className="k-note k-note-ok space-y-2" data-new-key="">
            <p className="font-semibold">{r.message}</p>
            <dl className="grid gap-x-5 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)] [&>dt]:text-(--tx2)">
              <dt>API address (where the other system sends its requests)</dt>
              <dd>
                <Address url={apiAddress} /> <CopyButton text={apiAddress} what="the API address" />
              </dd>
              <dt>Key for {r.name}</dt>
              <dd className="space-y-1">
                <code className="block break-all" data-key="">
                  {r.key}
                </code>
                <CopyKey text={r.key} />
              </dd>
            </dl>
            <p className="k-em2">
              The other system sends it with each request, as <code>Authorization: Bearer</code> followed by
              the key. Keep it as you would a password.
            </p>
          </div>
        ) : r ? (
          <p role={r.ok ? "status" : "alert"} className={`k-note ${r.ok ? "k-note-ok" : "k-note-bad"}`}>
            {r.message}
          </p>
        ) : null}

        {(l.adding || connections.length === 0) && (
          <section aria-labelledby="new-h" className="k-card max-w-[1000px]">
            <CardHead id="new-h" title="Make a connection" />
            <Form key={connections.length} method="post" preventScrollReset>
              <input type="hidden" name="intent" value="create" />
              <ConnectionFields prefix="new" courses={courseList} />
              <div className="k-cf">
                {connections.length > 0 && (
                  <Link to={listUrl} className="k-btn k-btn-alt">
                    Cancel
                  </Link>
                )}
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  Make the connection
                </button>
              </div>
            </Form>
          </section>
        )}

        {editing && !changed && editing.state !== "revoked" && (
          <section aria-labelledby="edit-h" className="k-card max-w-[1000px]">
            <CardHead id="edit-h" title={`Change ${editing.name}`} />
            <Form key={editing.id} method="post" preventScrollReset>
              <input type="hidden" name="intent" value="change" />
              <input type="hidden" name="id" value={editing.id} />
              <ConnectionFields prefix={`c-${editing.id}`} courses={courseList} current={editing} />
              <div className="k-cf">
                <Link to={listUrl} className="k-btn k-btn-alt">
                  Cancel
                </Link>
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  Save {editing.name}
                </button>
              </div>
            </Form>
          </section>
        )}
      </div>

      <SelectTable
        caption="Connections"
        one="connection"
        rows={connections}
        total={connections.length}
        columns={columns}
        sort={l.sort}
        pick={false}
        second={(c) => `Last used ${when(c.lastUsedAt)}`}
        empty={
          <ListEmpty says="No other system has a key yet. Fill in Make a connection, above, to give one a key, so that it can enrol people on your courses by itself: your online shop when someone buys a place, for example." />
        }
      />
    </div>
  );
}
