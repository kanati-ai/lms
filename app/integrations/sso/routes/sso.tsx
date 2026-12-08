import { data, Form, Link, Outlet, useLocation, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { KIcon, PhoneHead, Tag } from "~/components/kanati";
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
import { menuPermission } from "~/config/admin-menu";
import { loadSettings } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { ForYourItTeam, ListAdd, ListEmpty, usePanelChange } from "~/integrations/page-parts";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { listSort, sortRows } from "~/lib/list-sort";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import { previewConnections, saveConnections, typeNames } from "../admin.server";
import { samlSwitchOnProblem } from "../checks.server";
import { certificatesWords, KINDS, metadataPath, SERVICES, SSO_PAGE, startPath, whoWords } from "../config";
import { domainsOf } from "../domains.server";
import { CopyLine, PreviewCard, type PreviewData, when } from "../parts";
import { connectionsWithSecret, dropPending, secretHint } from "../secrets.server";
import { connectionStates } from "../state.server";
import type { Route } from "./+types/sso";

/**
 * Settings, Integrations, Organisation sign-in (decisions 44 and 47): the site's single sign-on connections, as a
 * list on the list pattern (docs/features/next-gen-look.md, "The list pages"). Each is a row with what it covers and
 * how it stands; choosing one shows in the panel beside the list who it lets in, its switch, its start address and
 * the way to change, prove and test it. Switching a connection on or off goes through Preview the change, Change history and undo, as every
 * setting does.
 */

const TITLE = "Organisation sign-in";
const SUB = "Integrations · Sign-in";

function AddButton() {
  return (
    <Link className="k-btn k-btn-pri" to={`${SSO_PAGE}/new`}>
      Add an organisation sign-in
    </Link>
  );
}

/** Prove the domain, over this page with the connection still chosen in the panel beside the list. */
const proveAddress = (id: string, domain: string) => `${SSO_PAGE}/${id}/domains/${domain}?sel=${id}`;

export const handle: FrameHandle<Route.ComponentProps["loaderData"]> = {
  title: TITLE,
  guides: ["ADM-INT-EX-02", "ADM-INT-HT-04", "ADM-INT-HT-05"],
  frame: {
    title: "heading",
    sub: () => SUB,
    // The page's add button is inside the page, beside its list, not in the top bar (ListAdd, ListEmpty).
    trail: () => integrationsTrail(),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Organisation sign-in",
            path: SSO_PAGE,
            search: at.search,
            exists: (id) => l.cards.some((c) => c.id === id),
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

const PERMISSION = () => menuPermission("/admin/integrations/sso");

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, PERMISSION());
  const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
  const states = await connectionStates(
    services.db,
    connections.map((c) => c.id),
  );
  const secrets = await connectionsWithSecret(services.db);
  const name = await typeNames(services);
  const base = services.baseURL.replace(/\/$/, "");
  const cards = [];
  for (const c of connections) {
    const s = states.get(c.id);
    const domains = (await domainsOf(services.db, c.id))
      .filter((d) => c.scope === "domains" && c.domains.includes(d.domain))
      .map((d) => ({ domain: d.domain, proved: Boolean(d.provedAt) }));
    const hint = await secretHint(services.db, c.id);
    cards.push({
      certificates: c.kind === "saml" ? certificatesWords(c.samlCertificates) : "",
      samlProblem: samlSwitchOnProblem(c),
      ...c,
      domainRows: c.domains.map((d) => domains.find((x) => x.domain === d) ?? { domain: d, proved: false }),
      who: whoWords(c, `${name(c.newType)}s`),
      secret: hint,
      hasSecret: secrets.has(c.id),
      people: s?.people ?? 0,
      lastAt: s?.lastAt?.toISOString() ?? null,
      refusedSince: s?.refusedSince?.toISOString() ?? null,
      test: s?.lastTestAt
        ? { at: s.lastTestAt.toISOString(), ok: Boolean(s.lastTestOk), words: s.lastTestWords ?? "" }
        : null,
      start: `${base}${startPath(c.slug)}`,
    });
  }
  const params = new URL(request.url).searchParams;
  const sort = listSort(params.get("sort"), ["name", "state", "people"], {
    by: "name",
    down: false,
  });
  // Just added (from Add an organisation sign-in): which one, and the change to undo, for the note above the list.
  const added = params.has("added") ? cards.find((c) => c.id === params.get("sel")) : undefined;
  return {
    added: added
      ? {
          name: added.name,
          changeId: params.get("added") || null,
          domains: added.scope === "domains" && added.domainRows.some((d) => !d.proved),
        }
      : null,
    sort,
    cards: sortRows(cards, sort, {
      name: (c) => c.name,
      state: (c) => (c.refusedSince ? 2 : c.on ? 0 : 1),
      people: (c) => c.people,
    }),
  };
}

type Result =
  | { stage: "preview"; preview: PreviewData }
  | { stage: "errors"; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor, access } = await requireStaff(services, request, PERMISSION());
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    return data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  if (intent === "cancel") {
    if (actor.id) await dropPending(services.db, actor.id);
    return data<Result>({ stage: "done", ok: true, message: "Nothing was changed." });
  }
  if (intent === "apply") {
    const r = await saveConnections(services, actor, form);
    if (!r.ok) return data<Result>({ stage: "errors", errors: r.errors }, { status: r.stale ? 409 : 400 });
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId ? "Saved." : "Nothing had changed, so nothing was saved.",
    });
  }
  if (intent === "toggle") {
    const id = String(form.get("id") ?? "");
    const on = form.get("to") === "on";
    const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
    if (!connections.some((c) => c.id === id))
      return data<Result>(
        { stage: "errors", errors: { _: "That connection could not be found." } },
        { status: 404 },
      );
    const after = connections.map((c) => (c.id === id ? { ...c, on } : c));
    const p = await previewConnections(services, actor, after, { connectionId: id });
    if (!p.ok) return data<Result>({ stage: "errors", errors: p.errors }, { status: 400 });
    return data<Result>({ stage: "preview", preview: p.preview });
  }
  if (intent === "remove") {
    const id = String(form.get("id") ?? "");
    const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
    const c = connections.find((x) => x.id === id);
    if (!c)
      return data<Result>(
        { stage: "errors", errors: { _: "That connection could not be found." } },
        { status: 404 },
      );
    if (c.on)
      return data<Result>(
        { stage: "errors", errors: { _: `Switch ${c.name} off before removing it.` } },
        { status: 400 },
      );
    const p = await previewConnections(
      services,
      actor,
      connections.filter((x) => x.id !== id),
      { connectionId: id },
    );
    if (!p.ok) return data<Result>({ stage: "errors", errors: p.errors }, { status: 400 });
    return data<Result>({ stage: "preview", preview: p.preview });
  }
  return data<Result>({ stage: "errors", errors: { _: "Choose what to change." } }, { status: 400 });
}

type Loaded = Route.ComponentProps["loaderData"];
type Card = Loaded["cards"][number];

/** Where a connection stands, in words: red only when its sign-ins are being refused. */
function StateMark({ c }: { c: Card }) {
  if (c.refusedSince) return <Tag tone="bad">{c.on ? "On, but failing" : "Off, was failing"}</Tag>;
  return c.on ? <Tag tone="ok">On</Tag> : <Tag>Off</Tag>;
}

const covers = (c: Card) =>
  c.scope === "domains" ? c.domainRows.map((d) => d.domain).join(", ") : "Any address it vouches for";

/**
 * The connection chosen in the list, in the panel beside it: what its card showed (what it covers, who it lets in,
 * how it stands, its start address and its switch), with Prove the domain, Change, Test the connection and, while
 * it is off, Remove. The frame draws the panel outside the page, so its forms are sent to the page's own address,
 * keeping what is chosen.
 */
function ConnectionPanel({ l }: { l: Loaded }) {
  const location = useLocation();
  const c = l.cards.find((x) => x.id === oneChosen(location.search));
  // Switching and removing are checked here in the panel, beside the control pressed.
  const change = usePanelChange<Result>(`sso-panel-${c?.id ?? ""}-${c?.on ? "on" : "off"}`);
  const busy = useNavigation().state !== "idle" || change.busy;
  if (!c)
    return (
      <PanelBody>
        <PanelNone>
          {l.cards.length
            ? "Choose an organisation sign-in in the list to see it here, with its switch and its start address."
            : "Once you add an organisation sign-in, choose it in the list to see it here."}
        </PanelNone>
      </PanelBody>
    );
  const to = `${SSO_PAGE}${location.search}`;
  /** The change to check, or why it can't be made, under the control that asked for it. */
  const checked = (from: string) =>
    change.asked !== from ? null : change.data?.stage === "preview" ? (
      <PreviewCard preview={change.data.preview} action={to} onCancel={change.close} />
    ) : change.data?.stage === "errors" ? (
      <p role="alert" className="k-note k-note-bad mx-3 mb-3">
        {Object.values(change.data.errors).join(" ")}
      </p>
    ) : null;
  const unproved = c.domainRows.filter((d) => !d.proved);
  const saml = c.kind === "saml";
  const why =
    !saml && !c.hasSecret
      ? "Can be switched on once its client secret is entered."
      : saml && c.samlProblem
        ? c.samlProblem
        : unproved.length
          ? `Can be switched on once ${unproved.map((d) => d.domain).join(" and ")} ${unproved.length === 1 ? "is" : "are"} proved.`
          : "";
  const canSwitch = c.on || !why;
  const prove = !c.on ? unproved[0] : undefined;
  return (
    // The wrapper holds the whole panel, its foot too, for whoever looks for this one.
    <div className="contents" data-sso-connection={c.slug}>
      <PanelBody
        foot={
          <>
            {prove ? (
              <Link
                className="k-btn k-btn-pri"
                to={proveAddress(c.id, prove.domain)}
                preventScrollReset
                aria-haspopup="dialog"
              >
                Prove the domain<span className="sr-only"> {prove.domain}</span>
              </Link>
            ) : null}
            <Link
              className={`k-btn ${prove ? "k-btn-alt" : "k-btn-pri"}`}
              to={`/admin/integrations/sso/${c.id}`}
            >
              Change<span className="sr-only"> {c.name}</span>
            </Link>
            {(c.hasSecret || saml) && (
              <Link className="k-btn k-btn-alt" to={`/admin/integrations/sso/${c.id}/test`} reloadDocument>
                Test the connection<span className="sr-only">: {c.name}</span>
              </Link>
            )}
          </>
        }
      >
        <section aria-label={c.name}>
          <PanelHead title={c.name} sub={`${SERVICES[c.service].name} · ${KINDS[c.kind]}`} />
          {c.refusedSince && (
            <p className="k-note k-note-bad mx-3 mb-2" data-sso-refused="">
              Sign-ins this way have failed since {when(c.refusedSince)}: the login service refused this
              site's details. Check the client ID and client secret, then test the connection.
            </p>
          )}
          {c.on && c.scope === "any" && (
            <p className="k-note k-note-warn mx-3 mb-2" data-sso-any="">
              This login service is trusted to vouch for any email address, including addresses of people who
              already have accounts here.
            </p>
          )}
          <change.Form
            method="post"
            action={to}
            preventScrollReset
            className="k-sp-form"
            onSubmit={() => change.ask("toggle")}
          >
            <input type="hidden" name="intent" value="toggle" />
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="to" value={c.on ? "off" : "on"} />
            <div className="items-center justify-between">
              <span id={`on-${c.id}`}>People can sign in this way</span>
              <button
                type="submit"
                role="switch"
                className="k-switch"
                aria-checked={c.on}
                aria-labelledby={`on-${c.id}`}
                aria-describedby={why && !c.on ? `why-${c.id}` : undefined}
                title={c.on ? `Switch ${c.name} off` : `Check, then switch ${c.name} on`}
                disabled={busy || !canSwitch}
              />
            </div>
            {why && !c.on && (
              <p id={`why-${c.id}`} className="k-hint">
                {why}
              </p>
            )}
          </change.Form>
          {checked("toggle")}
          <PanelFacts
            facts={[
              { name: "State", value: c.on ? "On" : "Off" },
              ...(c.scope === "domains"
                ? [
                    {
                      name: "Email domains",
                      value: (
                        <span className="grid justify-items-end gap-1">
                          {c.domainRows.map((d) => (
                            <span key={d.domain} className="flex flex-wrap items-center justify-end gap-2">
                              {d.domain}{" "}
                              {d.proved ? (
                                <Tag tone="ok">Domain proved</Tag>
                              ) : (
                                <>
                                  <Tag tone="warn">Not proved yet</Tag>
                                  <Link
                                    className="k-lnk inline-flex min-h-10 items-center"
                                    to={proveAddress(c.id, d.domain)}
                                    preventScrollReset
                                    aria-haspopup="dialog"
                                  >
                                    Prove the domain<span className="sr-only"> {d.domain}</span>
                                  </Link>
                                </>
                              )}
                            </span>
                          ))}
                        </span>
                      ),
                    },
                  ]
                : [
                    {
                      name: "Covers",
                      value: "Not tied to email domains: any address the login service vouches for",
                    },
                    {
                      name: "Email addresses",
                      value: c.trustEmails
                        ? "Any address it gives"
                        : "Only addresses the login service has checked",
                    },
                  ]),
              { name: "Who it lets in", value: c.who },
              {
                name: "Administrators",
                value: c.trustTwoStep
                  ? "The organisation's own two-step check is trusted instead of this site's code"
                  : "Also enter this site's authenticator code",
              },
              {
                name: "Emailed links",
                value:
                  c.scope === "any"
                    ? "Still available to everyone"
                    : c.allowLink
                      ? "Still available for these domains"
                      : "Not for these domains: people sign in this way only",
              },
              {
                name: "Signed in this way",
                value: c.people
                  ? `${c.people.toLocaleString("en-GB")} ${c.people === 1 ? "person" : "people"}, last ${when(c.lastAt)}`
                  : "Nobody yet",
              },
              saml
                ? {
                    name: "Signing certificates",
                    value: <span data-sso-certificates="">{c.certificates}</span>,
                  }
                : {
                    name: "Client secret",
                    value: c.secret ? `Ending ${c.secret.hint}, entered ${when(c.secret.at)}` : "Not entered",
                  },
              {
                name: "Last test",
                value: (
                  <span data-sso-test="">
                    {c.test
                      ? `Tested ${when(c.test.at)}: it ${c.test.ok ? "worked" : "didn't work"}. ${c.test.words}`
                      : "It hasn't been tested yet."}
                  </span>
                ),
              },
            ]}
          />
          <div className="k-sp-form">
            <CopyLine
              id={`start-${c.id}`}
              label="Start address"
              value={c.start}
              what={`the start address for ${c.name}`}
            />
            <p className="k-hint">
              Link to this from your portal: people already signed in there go straight in.
            </p>
            {saml && (
              <p className="k-hint">
                This site's SAML details for the login service:{" "}
                <a className="k-lnk" href={metadataPath(c.slug)} download={`${c.slug}-metadata.xml`}>
                  Download the metadata<span className="sr-only"> for {c.name}</span>
                </a>
                .
              </p>
            )}
          </div>
          <section aria-label="Actions">
            <h4 className="k-sp-cap">Actions</h4>
            {c.on ? (
              // People may be signing in this way, so it can't be removed while it is on: say how instead.
              <p className="k-hint mx-3" data-remove-why="">
                To remove {c.name}, switch it off first with "People can sign in this way" above. Then Remove
                appears here.
              </p>
            ) : (
              <div className="k-bulk">
                <change.Form
                  method="post"
                  action={to}
                  preventScrollReset
                  onSubmit={() => change.ask("remove")}
                >
                  <input type="hidden" name="intent" value="remove" />
                  <input type="hidden" name="id" value={c.id} />
                  <button type="submit" className="k-bi out" disabled={busy}>
                    <KIcon name="x" size={16} />
                    Remove<span className="sr-only"> {c.name}</span>
                  </button>
                </change.Form>
              </div>
            )}
            {checked("remove")}
          </section>
        </section>
      </PanelBody>
    </div>
  );
}

export default function SingleSignOnTab({ loaderData, actionData }: Route.ComponentProps) {
  const { cards, sort } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search) || null);
  const columns: ListColumn<Card>[] = [
    { header: "Name", main: true, sort: "name", cell: () => null },
    { header: "Login service", wide: true, cell: (c) => `${SERVICES[c.service].name} · ${KINDS[c.kind]}` },
    { header: "Covers", cell: (c) => covers(c) },
    { header: "Signed in this way", sort: "people", num: true, wide: true, cell: (c) => c.people },
    { header: "State", sort: "state", keep: true, cell: (c) => <StateMark c={c} /> },
  ];
  return (
    <div className="k-page k-lp" data-sso-tab="">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name and its line are here instead. */}
        <PhoneHead title={TITLE} sub={SUB} />
        <p className="k-cs max-w-3xl">
          People sign in with the login they already use at work or as a member, instead of an emailed link.
          Emailed links still work for everyone else.
        </p>
        {cards.length > 0 && (
          <ListAdd
            says={`${cards.length === 1 ? "1 organisation sign-in is" : `${cards.length} organisation sign-ins are`} set up. Choose one to switch it on or off, test it or change it.`}
          >
            <AddButton />
          </ListAdd>
        )}
        {loaderData.added && !result && (
          <div
            className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3"
            data-sso-added=""
          >
            <p role="status">
              Saved. {loaderData.added.name} is added, switched off, and listed in the change history. To
              finish, use the panel beside the list:{" "}
              {loaderData.added.domains
                ? "prove each email domain, test the connection"
                : "test the connection"}
              , then switch it on with "People can sign in this way".
            </p>
            {loaderData.added.changeId && (
              <Form method="post" preventScrollReset>
                <input type="hidden" name="intent" value="undo" />
                <input type="hidden" name="changeId" value={loaderData.added.changeId} />
                <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                  Undo
                </button>
              </Form>
            )}
          </div>
        )}
        {result?.stage === "saved" && (
          <div className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3">
            <p role="status">
              {result.message}
              {result.changeId ? " It is listed in the change history, where it can be undone." : ""}
            </p>
            {result.changeId && (
              <Form method="post" preventScrollReset>
                <input type="hidden" name="intent" value="undo" />
                <input type="hidden" name="changeId" value={result.changeId} />
                <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                  Undo
                </button>
              </Form>
            )}
          </div>
        )}
        {result?.stage === "done" && (
          <p
            role={result.ok ? "status" : "alert"}
            className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}
          >
            {result.message}
          </p>
        )}
        {result?.stage === "errors" && (
          <p role="alert" className="k-note k-note-bad">
            {Object.values(result.errors).join(" ")}
          </p>
        )}
        {result?.stage === "preview" && <PreviewCard preview={result.preview} />}
      </div>
      <SelectTable
        caption="Organisation sign-in connections"
        one="connection"
        rows={cards}
        total={cards.length}
        columns={columns}
        sort={sort}
        pick={false}
        second={(c) => covers(c)}
        empty={
          <ListEmpty says="No organisation sign-ins yet. Add one so your people can sign in with the work or membership login they already use, such as Microsoft 365 or Google, with no emailed link to wait for.">
            <AddButton />
          </ListEmpty>
        }
      />
      <div className="k-lp-notes pt-4">
        <p className="k-note k-note-warn">
          A connection tied to email domains can only be switched on once each of its domains is proved, so
          nobody can claim a domain they don't control.
        </p>
        <ForYourItTeam>
          <p>
            Organisation sign-in uses single sign-on: OpenID Connect for Microsoft 365, Google Workspace and
            Okta, or SAML for login services that offer only that. Each connection links one login service to
            the email domains it covers, or, for a login service such as a membership portal whose people use
            their own addresses, to anyone it vouches for. The technical details for each one are under
            Change.
          </p>
        </ForYourItTeam>
      </div>
      {/* Prove the domain opens over this page, at its own address. */}
      <Outlet />
    </div>
  );
}
