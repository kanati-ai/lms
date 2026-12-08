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
import { requireFreshProof } from "~/server/fresh-proof.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import { previewWebhooks, saveWebhooks, sendTest, webhookStates } from "../admin.server";
import { EVENTS, type PreviewData, WEBHOOKS_TAB, webhookPath } from "../config";
import { PreviewCard, when } from "../parts";
import { webhooksWithSecret } from "../secrets.server";
import type { Route } from "./+types/webhooks";

/**
 * Settings, Integrations, Tell other systems (decisions 45 and 47): the webhooks this site sends when something
 * happens, as a list on the list pattern (docs/features/next-gen-look.md, "The list pages"): each webhook is a row
 * with its state and last send, and choosing one shows in the panel beside the list its address, events and how its
 * sends are going, its switch, Send a test event, and the way to its own page. Switching one on or off and removing
 * one go through Preview the change, Change history and undo, as every setting does.
 */

const TITLE = "Tell other systems";
const SUB = "Integrations · Sharing information";
const ADD = "Add a system to tell";

function AddButton() {
  return (
    <Link className="k-btn k-btn-pri" to={`${WEBHOOKS_TAB}/new`} preventScrollReset aria-haspopup="dialog">
      {ADD}
    </Link>
  );
}

export const handle: FrameHandle<Route.ComponentProps["loaderData"]> = {
  title: TITLE,
  guides: ["ADM-INT-EX-03", "ADM-INT-HT-06"],
  frame: {
    title: "heading",
    sub: () => SUB,
    // The page's add button is inside the page, beside its list, not in the top bar (ListAdd, ListEmpty).
    trail: () => integrationsTrail(),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "System to tell",
            path: WEBHOOKS_TAB,
            search: at.search,
            exists: (id) => l.cards.some((w) => w.id === id),
            content: <WebhookPanel l={l} />,
          })
        : undefined,
  },
};

/** Choosing a webhook never fetches the list again: the panel reads it from the rows already here. */
export const shouldRevalidate = rowsRevalidate;

export function meta() {
  return [{ title: `${TITLE} | Integrations | Administration` }];
}

const PERMISSION = () => menuPermission("/admin/integrations/webhooks");

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, PERMISSION());
  const { webhooks } = (await loadSettings(services.db, services.siteName)).webhooks;
  const states = await webhookStates(
    services,
    webhooks.map((w) => w.id),
  );
  const secrets = await webhooksWithSecret(services.db);
  const cards = webhooks.map((w) => {
    const s = states.get(w.id);
    return {
      ...w,
      hasSecret: secrets.has(w.id),
      failingSince: s?.failingSince?.toISOString() ?? null,
      offAt: s?.offAt?.toISOString() ?? null,
      offWhy: s?.offWhy ?? null,
      waiting: s?.waiting ?? 0,
      last: s?.last
        ? { at: s.last.at.toISOString(), ok: s.last.ok, code: s.last.code, result: s.last.result }
        : null,
    };
  });
  const params = new URL(request.url).searchParams;
  const sort = listSort(params.get("sort"), ["name", "state", "last"], {
    by: "name",
    down: false,
  });
  // Just added (from Add a system to tell): which one, for the note above the list.
  const added = params.has("added") ? cards.find((w) => w.id === params.get("sel")) : undefined;
  return {
    added: added ? { name: added.name } : null,
    sort,
    cards: sortRows(cards, sort, {
      name: (w) => w.name,
      state: (w) => (w.on ? (w.failingSince ? 1 : 0) : w.offAt ? 3 : 2),
      last: (w) => w.last?.at,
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
  if (intent === "cancel") return data<Result>({ stage: "done", ok: true, message: "Nothing was changed." });
  // Sending the site's events to another address, or a new signing secret, asks for fresh proof of who is doing
  // it (ASVS 4.0.3 V4.3.3).
  if (intent === "apply" || intent === "replace")
    await requireFreshProof(services, request, new URL(request.url).pathname);
  if (intent === "apply") {
    const r = await saveWebhooks(services, actor, form);
    if (!r.ok) return data<Result>({ stage: "errors", errors: r.errors }, { status: r.stale ? 409 : 400 });
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId ? "Saved." : "Nothing had changed, so nothing was saved.",
    });
  }
  const id = String(form.get("id") ?? "");
  const { webhooks } = (await loadSettings(services.db, services.siteName)).webhooks;
  const w = webhooks.find((x) => x.id === id);
  if (!w)
    return data<Result>(
      { stage: "errors", errors: { _: "That webhook could not be found." } },
      { status: 404 },
    );
  if (intent === "toggle") {
    const on = form.get("to") === "on";
    const p = await previewWebhooks(
      services,
      webhooks.map((x) => (x.id === id ? { ...x, on } : x)),
      { webhookId: id },
    );
    if (!p.ok) return data<Result>({ stage: "errors", errors: p.errors }, { status: 400 });
    return data<Result>({ stage: "preview", preview: p.preview });
  }
  if (intent === "remove") {
    if (w.on)
      return data<Result>(
        { stage: "errors", errors: { _: `Switch ${w.name} off before removing it.` } },
        { status: 400 },
      );
    const p = await previewWebhooks(
      services,
      webhooks.filter((x) => x.id !== id),
      { webhookId: id },
    );
    if (!p.ok) return data<Result>({ stage: "errors", errors: p.errors }, { status: 400 });
    return data<Result>({ stage: "preview", preview: p.preview });
  }
  if (intent === "test") {
    const r = await sendTest(services, actor, w);
    // A send the other system didn't take is still an answer to this request: with an error status the page
    // wouldn't read its data again, so the list and the delivery log would go on showing the send before.
    return data<Result>({ stage: "done", ok: r.ok, message: r.message });
  }
  return data<Result>({ stage: "errors", errors: { _: "Choose what to change." } }, { status: 400 });
}

type Loaded = Route.ComponentProps["loaderData"];
type Card = Loaded["cards"][number];

/** Where a webhook stands, in words: red only when it switched itself off after failing. */
function StateMark({ w }: { w: Card }) {
  if (w.on && w.failingSince) return <Tag tone="warn">On, but failing</Tag>;
  if (w.on) return <Tag tone="ok">On</Tag>;
  if (w.offAt) return <Tag tone="bad">Switched itself off</Tag>;
  return <Tag>Off</Tag>;
}

const lastWords = (w: Card) =>
  w.last
    ? `${when(w.last.at).replace(/^./, (ch) => ch.toUpperCase())}: ${w.last.result}${w.last.code && !w.last.ok ? ` (It answered ${w.last.code}.)` : w.last.code ? ` (${w.last.code})` : ""}`
    : "Nothing sent yet";

/**
 * The list's Last send: one short line, what happened and when ("Not delivered, today at 16:44"). What it means
 * and what to do is in the chosen system's panel, under Last send.
 */
const lastShort = (w: Card) =>
  w.last ? `${w.last.ok ? "Delivered" : "Not delivered"}, ${when(w.last.at)}` : "Nothing sent yet";

/**
 * The webhook chosen in the list, in the panel beside it: what its card showed (its address, events, how its sends
 * are going and its switch), with the way to its own page, Send a test event and, while it is off, Remove. The frame
 * draws the panel outside the page, so its forms are sent to the page's own address, keeping what is chosen.
 */
function WebhookPanel({ l }: { l: Loaded }) {
  const location = useLocation();
  const w = l.cards.find((x) => x.id === oneChosen(location.search));
  // Switching and removing are checked here in the panel, beside the control pressed.
  const change = usePanelChange<Result>(`webhook-panel-${w?.id ?? ""}-${w?.on ? "on" : "off"}`);
  const busy = useNavigation().state !== "idle" || change.busy;
  if (!w)
    return (
      <PanelBody>
        <PanelNone>
          {l.cards.length
            ? "Choose a system in the list to see it here, with its switch and how its messages are going."
            : "Once you add a system to tell, choose it in the list to see it here."}
        </PanelNone>
      </PanelBody>
    );
  const to = `${WEBHOOKS_TAB}${location.search}`;
  const why = !w.hasSecret ? "Can be switched on once it has a signing secret: make one on its page." : "";
  /** The change to check, or why it can't be made, under the control that asked for it. */
  const checked = (from: string) =>
    change.asked !== from ? null : change.data?.stage === "preview" ? (
      <PreviewCard preview={change.data.preview} action={to} onCancel={change.close} />
    ) : change.data?.stage === "errors" ? (
      <p role="alert" className="k-note k-note-bad mx-3 mb-3">
        {Object.values(change.data.errors).join(" ")}
      </p>
    ) : null;
  return (
    // The wrapper holds the whole panel, its foot too, for whoever looks for this one.
    <div className="contents" data-webhook={w.name}>
      <PanelBody
        foot={
          <>
            <Link className="k-btn k-btn-pri" to={webhookPath(w.id)}>
              Change and delivery log<span className="sr-only">: {w.name}</span>
            </Link>
            {w.hasSecret && (
              <Form method="post" action={to} preventScrollReset>
                <input type="hidden" name="intent" value="test" />
                <input type="hidden" name="id" value={w.id} />
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  Send a test event<span className="sr-only"> to {w.name}</span>
                </button>
              </Form>
            )}
          </>
        }
      >
        <section aria-label={w.name}>
          <PanelHead title={w.name} sub={<span className="wrap-anywhere">{w.url}</span>} />
          {w.offAt && !w.on && (
            <p className="k-note k-note-bad mx-3 mb-2" data-webhook-switched-off="">
              Switched itself off {when(w.offAt)}. {w.offWhy} Fix the receiver, send a test event, then switch
              it back on.
            </p>
          )}
          {w.failingSince && w.on && (
            <p className="k-note k-note-warn mx-3 mb-2" data-webhook-failing="">
              Sends have failed since {when(w.failingSince)}. The site keeps trying; after 3 days of failures
              the webhook switches itself off.
            </p>
          )}
          <PanelFacts
            facts={[
              { name: "State", value: w.on ? "On" : "Off" },
              { name: "Last send", value: <span data-webhook-last="">{lastWords(w)}</span> },
              {
                name: "Waiting",
                value: w.waiting ? `${w.waiting.toLocaleString("en-GB")} to send` : "Nothing",
              },
            ]}
          />
          <change.Form
            method="post"
            action={to}
            preventScrollReset
            className="k-sp-form"
            onSubmit={() => change.ask("toggle")}
          >
            <input type="hidden" name="intent" value="toggle" />
            <input type="hidden" name="id" value={w.id} />
            <input type="hidden" name="to" value={w.on ? "off" : "on"} />
            <div className="items-center justify-between">
              <span id={`on-${w.id}`}>Send these events</span>
              <button
                type="submit"
                role="switch"
                className="k-switch"
                aria-checked={w.on}
                aria-labelledby={`on-${w.id}`}
                aria-describedby={why && !w.on ? `why-${w.id}` : undefined}
                title={w.on ? `Switch ${w.name} off` : `Check, then switch ${w.name} on`}
                disabled={busy || (!w.on && Boolean(why))}
              />
            </div>
            {why && !w.on && (
              <p id={`why-${w.id}`} className="k-hint">
                {why}
              </p>
            )}
          </change.Form>
          {checked("toggle")}
          <h4 className="k-sp-cap">Events</h4>
          <ul className="k-sp-rows">
            {w.events.map((e) => (
              <li key={e}>
                <div className="min-w-0">
                  {EVENTS[e]}
                  <small>
                    <code>{e}</code>
                  </small>
                </div>
              </li>
            ))}
          </ul>
          <section aria-label="Actions">
            <h4 className="k-sp-cap">Actions</h4>
            {w.on ? (
              // A system being told can't be removed while messages may be on their way to it: say how instead.
              <p className="k-hint mx-3" data-remove-why="">
                To remove {w.name}, switch it off first with "Send these events" above. Then Remove appears
                here.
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
                  <input type="hidden" name="id" value={w.id} />
                  <button type="submit" className="k-bi out" disabled={busy}>
                    <KIcon name="x" size={16} />
                    Remove<span className="sr-only"> {w.name}</span>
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

export default function WebhooksTab({ loaderData, actionData }: Route.ComponentProps) {
  const { cards, sort } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search) || null);
  const columns: ListColumn<Card>[] = [
    { header: "Name", main: true, sort: "name", cell: () => null },
    { header: "Events", wide: true, num: true, cell: (w) => w.events.length },
    {
      header: "Last send",
      sort: "last",
      cell: (w) => <span data-webhook-last-short="">{lastShort(w)}</span>,
    },
    { header: "State", sort: "state", keep: true, cell: (w) => <StateMark w={w} /> },
  ];
  return (
    <div className="k-page k-lp" data-webhooks-tab="">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name and its line are here instead. */}
        <PhoneHead title={TITLE} sub={SUB} />
        <p className="k-cs max-w-3xl">
          When something happens here, this site sends a short, signed message to another of your systems,
          such as your HR system or customer records system (CRM), at an address that system gives you. Each
          message names the person (by their id and email address) and the course, and nothing else about
          them. If the other system doesn't answer, the message is tried again over about 31 hours.
        </p>
        {cards.length > 0 && (
          <ListAdd
            says={`${cards.length === 1 ? "1 system is" : `${cards.length} systems are`} set up to be told. Choose one to switch it on or off, send it a test event or change it.`}
          >
            <AddButton />
          </ListAdd>
        )}
        {loaderData.added && !result && (
          <p role="status" className="k-note k-note-ok" data-webhook-added="">
            {loaderData.added.name} is added, switched off. To finish, use the panel beside the list: send it
            a test event, then switch it on with "Send these events".
          </p>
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
            data-webhook-result=""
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
        caption="Webhooks"
        one="webhook"
        rows={cards}
        total={cards.length}
        columns={columns}
        sort={sort}
        pick={false}
        second={(w) => <span className="wrap-anywhere">{w.url}</span>}
        empty={
          <ListEmpty says="No systems are told yet. Add one so that another of your systems, such as your HR system or customer records system (CRM), hears straight away when someone enrols, completes, passes, gets a certificate or buys a course, with nobody copying it across by hand.">
            <AddButton />
          </ListEmpty>
        }
      />
      <div className="k-lp-notes pt-4">
        <ForYourItTeam>
          <p>
            These are webhooks, following the Standard Webhooks specification, signed with HMAC-SHA256. Each
            one has its own signing secret, shown once when it is added. The events, and how a receiver checks
            a signature, are in the product's API description (docs/api/openapi.yaml, under webhooks).
          </p>
        </ForYourItTeam>
        <p className="k-note">
          Want to connect to an app without writing code? Ready-made Zapier, Make and n8n connections are
          planned, on the roadmap.
        </p>
      </div>
      {/* Add a system to tell opens over this page, at its own address. */}
      <Outlet />
    </div>
  );
}
