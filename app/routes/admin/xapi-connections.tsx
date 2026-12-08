import { useEffect } from "react";
import { data, Form, Link, useLocation, useNavigation } from "react-router";
import { KIcon, PhoneHead, SetRow, Tag } from "~/components/kanati";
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
import { AskFirst, Popup, PopupActions } from "~/components/popup";
import { PlainRow, TileActions } from "~/components/setting-plain-row";
import { SettingGroup, SettingNote } from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { applyChange, loadSettings } from "~/config/store.server";
import { Address, CopyButton, ListAdd, ListEmpty, whenInWords } from "~/integrations/page-parts";
import type { FrameHandle } from "~/lib/frame";
import { dayFrom, KEY_MAX_DAYS, KEY_SUGGESTED_DAYS } from "~/lib/key-dates";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortRows } from "~/lib/list-sort";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import {
  createConnection,
  getForwarding,
  listConnections,
  revokeConnection,
  saveForwarding,
} from "~/server/xapi/admin.server";
import type { Route } from "./+types/xapi-connections";

type Loaded = Awaited<ReturnType<typeof loader>>;

const PATH = "/admin/xapi-connections";
/** How the connections stand, as a sentence beside the page's name: "3 learning tools have been connected; 2 are working." */
function countLine(l: Loaded): string {
  if (l.all === 0) return "No learning tools are connected yet.";
  const made = l.all === 1 ? "1 learning tool has" : `${l.all.toLocaleString("en-GB")} learning tools have`;
  const working =
    l.active === l.all
      ? l.all === 1
        ? "it is working"
        : "all are working"
      : l.active === 0
        ? "none is working now"
        : `${l.active.toLocaleString("en-GB")} ${l.active === 1 ? "is" : "are"} working`;
  return `${made} been connected; ${working}.`;
}

/**
 * The page's one main button: a new connection, in a pop-up. It sits in the page beside the list (above it, or in
 * its place while there is none), never in the top bar, which is the site's own.
 */
function NewConnection() {
  const busy = useNavigation().state !== "idle";
  return (
    <Popup
      label={
        <>
          <KIcon name="plus" size={16} />
          Connect a learning tool
        </>
      }
      openerClassName="k-btn k-btn-pri"
      title="Connect a learning tool"
    >
      <Form method="post" action={PATH}>
        <input type="hidden" name="intent" value="create" />
        <SetRow label="Name" htmlFor="xc-name">
          <input
            id="xc-name"
            name="name"
            required
            maxLength={100}
            placeholder="Such as the tool it's for"
            className="k-field"
          />
        </SetRow>
        <SetRow label="May send records here" htmlFor="xc-write" fit>
          <input id="xc-write" type="checkbox" name="canWrite" defaultChecked className="k-switch" />
        </SetRow>
        <SetRow label="May read every record kept here" htmlFor="xc-read" fit>
          <input id="xc-read" type="checkbox" name="canRead" className="k-switch" />
        </SetRow>
        <SetRow
          label="Secret expires"
          htmlFor="xc-expires"
          hint="The secret stops working at the end of this day, at most two years from today. Connect the tool again before then."
        >
          <input
            id="xc-expires"
            name="expires"
            type="date"
            required
            min={dayFrom(1)}
            max={dayFrom(KEY_MAX_DAYS)}
            defaultValue={dayFrom(KEY_SUGGESTED_DAYS)}
            className="k-field"
          />
        </SetRow>
        <PopupActions>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Make the connection
          </button>
        </PopupActions>
      </Form>
    </Popup>
  );
}

// Reached from the Integrations home (decision 47), as "Learning records". The top bar carries the page's name and
// its counts; the right panel shows the connection chosen in the list.
export const handle: FrameHandle<Loaded> = {
  title: "Learning record connections",
  guides: ["ADM-RPT-HT-03"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    trail: () => integrationsTrail(),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Connection",
            path: PATH,
            search: at.search,
            content: <ConnectionPanel d={l} />,
            exists: (id) => l.connections.some((c) => c.id === id),
          })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Learning record connections | Administration" }];
}

/** Every connection is in the loader's data: choosing one does not fetch the list again. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["name", "made", "last"] as const;

/** Connecting other learning tools to the site's record store, and forwarding to another (decision 0016). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/xapi-connections"));
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const asked = url.searchParams.get("show") ?? "";
  const show = asked === "active" || asked === "ended" ? asked : "";
  const sort = listSort(url.searchParams.get("sort"), SORTS, { by: "made", down: true });
  const all = (await listConnections(services.db)).map((c) => ({
    ...c,
    createdAt: c.createdAt.toISOString(),
    lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
    revokedAt: c.revokedAt?.toISOString() ?? null,
    expiresAt: c.expiresAt?.toISOString() ?? null,
  }));
  const shown = all.filter(
    (c) =>
      (!q || `${c.name} ${c.key}`.toLowerCase().includes(q.toLowerCase())) &&
      (show === "" || (show === "active") === !c.revokedAt),
  );
  return {
    endpoint: new URL("/xapi/", services.baseURL).href,
    connections: sortRows(shown, sort, {
      name: (c) => c.name,
      made: (c) => c.createdAt,
      last: (c) => c.lastUsedAt,
    }),
    all: all.length,
    active: all.filter((c) => !c.revokedAt).length,
    filters: { q, show },
    sort,
    forwarding: await getForwarding(services.db),
    websites: (await loadSettings(services.db, services.siteName)).recordStore.websites,
  };
}

type Result =
  | { kind: "created"; ok: true; name: string; key: string; secret: string }
  | { kind: "message"; ok: boolean; message: string; field?: "endpoint" | "key" | "secret" | "websites" };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, menuPermission("/admin/xapi-connections"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "create") {
    const name = String(form.get("name") ?? "");
    const r = await createConnection(services.db, actor, {
      name,
      canWrite: form.get("canWrite") === "on",
      canRead: form.get("canRead") === "on",
      expires: String(form.get("expires") ?? ""),
    });
    if (!r.ok) return data<Result>({ kind: "message", ok: false, message: r.message }, { status: 400 });
    return data<Result>({ kind: "created", ok: true, name: name.trim(), key: r.key, secret: r.secret });
  }
  if (intent === "revoke") {
    const r = await revokeConnection(services.db, actor, String(form.get("id") ?? ""));
    return data<Result>({ kind: "message", ...r }, { status: r.ok ? 200 : 400 });
  }
  if (intent === "forwarding") {
    const r = await saveForwarding(
      services.db,
      actor,
      services.secret,
      {
        on: form.get("on") === "on",
        endpoint: String(form.get("endpoint") ?? ""),
        key: String(form.get("key") ?? ""),
        secret: String(form.get("secret") ?? ""),
      },
      services.baseURL,
    );
    return data<Result>({ kind: "message", ...r }, { status: r.ok ? 200 : 400 });
  }
  if (intent === "websites") {
    // The record store's list of websites, in the configuration model (xapi/cors.ts): one address on each line.
    const websites = String(form.get("websites") ?? "")
      .split(/\r?\n/)
      .map((w) => w.trim().replace(/\/$/, ""))
      .filter(Boolean);
    const r = await applyChange(
      services.db,
      actor,
      "recordStore",
      { websites },
      { siteName: services.siteName },
    );
    if (!r.ok)
      return data<Result>(
        {
          kind: "message",
          ok: false,
          field: "websites",
          message: `Not saved: ${Object.values(r.errors)[0] ?? "check the addresses."}`,
        },
        { status: 400 },
      );
    return data<Result>({ kind: "message", ok: true, message: "The websites are saved." });
  }
  return data<Result>(
    {
      kind: "message",
      ok: false,
      message: "That didn't work: the page asked for something it can't do. Try again.",
    },
    { status: 400 },
  );
}

/** A date and time in words, as the rest of the site writes them: "20 November 2026 at 15:47". */
const when = (iso: string | null) => whenInWords(iso, "Never");

/** A date in words: "20 November 2026". */
const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Europe/London",
      })
    : "";

type Row = Loaded["connections"][number];

/** A secret past the end of its last day no longer works (the record store refuses it). */
const expired = (c: Pick<Row, "expiresAt">) =>
  Boolean(c.expiresAt && new Date(c.expiresAt).getTime() <= Date.now());

const can = (c: Pick<Row, "canWrite" | "canRead">) =>
  c.canWrite && c.canRead ? "Sends and reads records" : c.canWrite ? "Sends records" : "Reads records";

/** Ending a connection is asked first, in the site's own pop-up: it stops working at once and can't be restarted. */
function EndConnection({ c }: { c: Row }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  return (
    <AskFirst
      label={`End ${c.name}'s connection`}
      openerClassName="k-btn k-btn-alt"
      disabled={busy}
      title={`End ${c.name}'s connection?`}
      says="It stops working straight away and can't be restarted; you would make a new one."
      confirm="End the connection"
      fields={{ intent: "revoke", id: c.id }}
      action={`${PATH}${location.search}`}
    />
  );
}

/** The right panel: the connection chosen in the list, with the way to end it. */
function ConnectionPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const id = oneChosen(location.search);
  const c = d.connections.find((x) => x.id === id);
  if (!c)
    return (
      <PanelBody>
        <PanelNone>
          {d.all
            ? "Choose a connection in the list to see its key, what it may do and when it was last used."
            : "Once you connect a learning tool, choose it in the list to see it here."}
        </PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody foot={c.revokedAt ? undefined : <EndConnection c={c} />}>
      <PanelHead
        title={c.name}
        sub={
          c.revokedAt
            ? `Ended on ${when(c.revokedAt)}`
            : expired(c)
              ? `Stopped working at the end of ${day(c.expiresAt as string)}`
              : "Working"
        }
      />
      <PanelFacts
        facts={[
          { name: "Key (its username)", value: <code className="break-all">{c.key}</code> },
          { name: "What it may do", value: can(c) },
          { name: "Made", value: when(c.createdAt) },
          { name: "Last used", value: when(c.lastUsedAt) },
          {
            name: "Secret works until",
            value: c.expiresAt ? `The end of ${day(c.expiresAt)}` : "No end date yet",
          },
          { name: "Record store address", value: <Address url={d.endpoint} /> },
        ]}
      />
    </PanelBody>
  );
}

export default function XapiConnections({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const { endpoint, connections, forwarding } = d;
  const r = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  useOpenWhenChosen(connections.find((c) => c.id === oneChosen(location.search))?.id);
  // A forwarding mistake is said at its own field, which is marked, not at the top of the page.
  const fwd = r?.kind === "message" && !r.ok && r.field && r.field !== "websites" ? r : null;
  const websitesError = r?.kind === "message" && !r.ok && r.field === "websites" ? r.message : null;
  const fwdMistake = (field: "endpoint" | "key" | "secret", help?: string) => {
    const ids = [fwd?.field === field ? `fwd-${field}-error` : "", help ?? ""].filter(Boolean).join(" ");
    return {
      "aria-invalid": fwd?.field === field ? true : undefined,
      "aria-describedby": ids || undefined,
    };
  };
  const fwdError = (field: "endpoint" | "key" | "secret") =>
    fwd?.field === field ? (
      <p id={`fwd-${field}-error`} role="alert" className="k-err" data-forwarding-error="">
        {fwd.message}
      </p>
    ) : null;
  // Focus goes to the field the mistake is about, so it is in view and can be put right at once.
  useEffect(() => {
    if (fwd) document.getElementById(`fwd-${fwd.field}`)?.focus();
  }, [fwd]);
  const filtered = Boolean(d.filters.q || d.filters.show);
  const showLink = (show: string) => `${PATH}${withoutSelection(location.search, { show })}`;
  // Every column reads at a desktop's width with the panel open beside the list, where the list has about 600
  // pixels: four columns, the last use as a day on one line, and the status never wrapping. The key and when the
  // connection was made, in full, are in the panel, where the key can be read and copied whole.
  const columns: ListColumn<Row>[] = [
    { header: "Name", main: true, sort: "name", cell: () => null },
    { header: "What it may do", cell: (c) => can(c) },
    {
      header: "Last used",
      sort: "last",
      cell: (c) => <span className="whitespace-nowrap">{c.lastUsedAt ? day(c.lastUsedAt) : "Never"}</span>,
    },
    {
      header: "Status",
      keep: true,
      cell: (c) =>
        c.revokedAt ? <Tag>Ended</Tag> : expired(c) ? <Tag>Expired</Tag> : <Tag tone="ok">Working</Tag>,
    },
  ];
  return (
    <div className="k-page k-lp" data-xapi-connections="">
      <div className="k-lp-notes">
        <PhoneHead title="Learning record connections" sub={countLine(d)} />
        <p className="k-cs max-w-4xl">
          This site keeps its own learning record store: a record of what each learner did in a course, kept
          in a standard form called xAPI that many learning tools share. Courses on this site that report in
          xAPI, or in cmi5 (a standard way for a course to start and report its results), already use it.
          Other learning tools can send their records here, or read them, with a connection. Records about
          people on this site are linked to them by their email address.
        </p>
        {r && r.kind === "created" ? (
          <div role="status" className="k-note k-note-ok max-w-4xl space-y-2">
            <p className="font-semibold">
              Connection made for {r.name}. Copy the secret now: it isn't shown again.
            </p>
            <dl className="grid gap-x-5 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)] [&>dt]:text-(--tx2)">
              <dt>Record store address (endpoint)</dt>
              <dd>
                <Address url={endpoint} /> <CopyButton text={endpoint} what="the record store address" />
              </dd>
              <dt>Key (username)</dt>
              <dd>
                <code className="break-all">{r.key}</code> <CopyButton text={r.key} what="the key" />
              </dd>
              <dt>Secret (password)</dt>
              <dd>
                <code className="break-all">{r.secret}</code> <CopyButton text={r.secret} what="the secret" />
              </dd>
            </dl>
            <p className="k-em2">
              Enter these three in the other learning tool, where it asks for a learning record store.
            </p>
          </div>
        ) : r && !(r.kind === "message" && r.field) ? (
          <p role={r.ok ? "status" : "alert"} className={`k-note ${r.ok ? "k-note-ok" : "k-note-bad"}`}>
            {r.message}
          </p>
        ) : null}
        {d.all > 0 && (
          <ListAdd
            says={`${d.all === 1 ? "1 learning tool has" : `${d.all.toLocaleString("en-GB")} learning tools have`} been connected. Choose one to see its key or end its connection.`}
          >
            <NewConnection />
          </ListAdd>
        )}
      </div>

      <section aria-labelledby="list-h">
        <h2 id="list-h" className="sr-only">
          Connections
        </h2>
        {d.all > 0 && (
          <Form
            method="get"
            role="search"
            aria-label="Find connections"
            className="k-ltools"
            preventScrollReset
          >
            {d.filters.show && <input type="hidden" name="show" value={d.filters.show} />}
            <label className="k-search">
              <KIcon name="search" size={16} />
              <span className="sr-only">Search by name or key</span>
              <input name="q" type="search" defaultValue={d.filters.q} placeholder="Search connections" />
            </label>
            <ShowLinks
              options={(
                [
                  ["", "All"],
                  ["active", "Working"],
                  ["ended", "Ended"],
                ] as const
              ).map(([value, label]) => ({ label, to: showLink(value), current: d.filters.show === value }))}
            />
          </Form>
        )}
        <SelectTable
          caption="Connections"
          one="connection"
          pick={false}
          rows={connections}
          total={connections.length}
          columns={columns}
          sort={d.sort}
          second={(c) => `${can(c)}. Last used: ${when(c.lastUsedAt)}.`}
          empty={
            filtered ? (
              <>
                <span>No connections match the search or the choice of Working or Ended.</span>
                <Link to={PATH} className="k-btn k-btn-alt k-btn-sm">
                  Clear the filters
                </Link>
              </>
            ) : (
              <ListEmpty says="No other learning tools are connected yet. Connect one so that its records, such as a simulation or an assessment app, sit here beside the site's own, and your reports show the whole picture.">
                <NewConnection />
              </ListEmpty>
            )
          }
        />
      </section>

      {/* Forwarding has a store of its own, outside the configuration model, and is saved by its own button:
          it is recorded in the audit log but not in the change history, so it is not a settings form. It sits
          below the list, in the settings form's group and rows. */}
      <div className="k-lp-notes mt-6 max-w-4xl">
        <SettingGroup title="Forward a copy to another record store">
          <SettingNote>
            <p>
              Optional: send a copy of every new learning record to another xAPI record store, such as your
              organisation's own. Records are still kept here if it can't be reached.
            </p>
            {forwarding && (
              <p className="mt-1" data-forwarding-last="">
                {forwarding.lastOkAt
                  ? `A copy was last sent on ${when(forwarding.lastOkAt.toString())}.`
                  : "No copy has been sent yet."}
                {forwarding.lastError
                  ? ` The last problem was on ${when(forwarding.lastErrorAt?.toString() ?? null)}: ${forwarding.lastError}`
                  : ""}
              </p>
            )}
          </SettingNote>
          <Form method="post" action={`${PATH}${location.search}`}>
            <input type="hidden" name="intent" value="forwarding" />
            <PlainRow label="Forward a copy of every record" htmlFor="fwd-on">
              <input
                id="fwd-on"
                type="checkbox"
                name="on"
                defaultChecked={forwarding?.on ?? false}
                className="k-switch"
              />
            </PlainRow>
            <PlainRow label="The other record store's address (endpoint)" htmlFor="fwd-endpoint">
              <div className="w-full">
                <input
                  id="fwd-endpoint"
                  name="endpoint"
                  type="url"
                  defaultValue={forwarding?.endpoint ?? ""}
                  placeholder="https://"
                  className="k-field st-text"
                  {...fwdMistake("endpoint")}
                />
                {fwdError("endpoint")}
              </div>
            </PlainRow>
            <PlainRow label="The key it gave you" htmlFor="fwd-key">
              <div className="w-full">
                <input
                  id="fwd-key"
                  name="key"
                  defaultValue={forwarding?.key ?? ""}
                  autoComplete="off"
                  className="k-field st-text"
                  {...fwdMistake("key")}
                />
                {fwdError("key")}
              </div>
            </PlainRow>
            <PlainRow
              label="The secret it gave you"
              htmlFor="fwd-secret"
              help={forwarding ? "Leave this empty to keep the saved one." : undefined}
              helpId="fwd-secret-help"
            >
              <div className="w-full">
                <input
                  id="fwd-secret"
                  name="secret"
                  type="password"
                  autoComplete="new-password"
                  className="k-field st-text"
                  {...fwdMistake("secret", forwarding ? "fwd-secret-help" : undefined)}
                />
                {fwdError("secret")}
              </div>
            </PlainRow>
            <TileActions>
              {/* A quiet button: the page's one main button is Connect a learning tool, above the list. */}
              <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                Save the forwarding settings
              </button>
            </TileActions>
          </Form>
        </SettingGroup>
        <SettingGroup title="Websites that may send records from a browser">
          <SettingNote>
            <p>
              Courses on this site can always send records. A learning tool that sends them from a page in the
              learner's browser, on a website of its own, needs that website listed here, one address on each
              line (such as https://tool.example.org). Tools that send records from their own servers need
              nothing here.
            </p>
          </SettingNote>
          <Form method="post" action={`${PATH}${location.search}`}>
            <input type="hidden" name="intent" value="websites" />
            <PlainRow label="Websites, one on each line" htmlFor="rs-websites">
              <div className="w-full">
                <textarea
                  id="rs-websites"
                  name="websites"
                  rows={3}
                  defaultValue={d.websites.join("\n")}
                  className="k-field st-text"
                  aria-invalid={websitesError ? true : undefined}
                  aria-describedby={websitesError ? "rs-websites-error" : undefined}
                />
                {websitesError && (
                  <p id="rs-websites-error" role="alert" className="k-err">
                    {websitesError}
                  </p>
                )}
              </div>
            </PlainRow>
            <TileActions>
              <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                Save the websites
              </button>
            </TileActions>
          </Form>
        </SettingGroup>
      </div>
    </div>
  );
}
