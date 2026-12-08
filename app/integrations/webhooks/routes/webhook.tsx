import { eq } from "drizzle-orm";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { PhoneHead, Tag } from "~/components/kanati";
import { Popup, PopupActions } from "~/components/popup";
import { RoutePopup, RoutePopupClose } from "~/components/route-popup";
import { menuPermission } from "~/config/admin-menu";
import { loadSettings } from "~/config/store.server";
import { settingChanges } from "~/db/schema";
import { requireIntegrations } from "~/integrations/guard.server";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import {
  deliveryLog,
  previewWebhooks,
  replaceSecret,
  saveWebhooks,
  sendAgain,
  sendTest,
} from "../admin.server";
import {
  EVENT_TYPES,
  EVENTS,
  type EventType,
  LOG_DAYS,
  type PreviewData,
  TEST_EVENT,
  WEBHOOKS_TAB,
  type Webhook,
  webhookPath,
  webhookSchema,
} from "../config";
import { NewSecret, PreviewCard, when } from "../parts";
import { secretHint } from "../secrets.server";
import type { Route } from "./+types/webhook";

/**
 * Add a webhook, or change one, with its delivery log (decision 45). Saved through Preview the change, with change
 * history and undo. A new webhook's signing secret is made when it is saved and shown once; Replace the secret
 * makes a new one, shown once, while the old one signs beside it for 24 hours, after asking first in a pop-up. The
 * log lists each send in the last 30 days, with Send again. Adding one opens over Tell other systems in the shared
 * pop-up, at its own address; changing one is a page.
 */

const isNew = (params: { webhookId?: string }) => !params.webhookId || params.webhookId === "new";

/** The line under the page's name: where it sits (decision 47). */
const SUB = "Integrations · Tell other systems";

// Adding one opens over Tell other systems (app/routes.ts), so the top bar goes on naming that page; changing one is
// a page of its own.
export const handle: FrameHandle<{ existing: boolean }> = {
  title: "Tell other systems",
  guides: ["ADM-INT-HT-06", "ADM-INT-RF-03"],
  frame: {
    title: "heading",
    name: (d) => (d?.existing ? "Change a system to tell" : "Tell other systems"),
    sub: (d) => (d?.existing ? SUB : "Integrations · Sharing information"),
    trail: (d) =>
      d?.existing
        ? integrationsTrail([{ label: "Tell other systems", to: WEBHOOKS_TAB }], "Change a system to tell")
        : integrationsTrail(),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData?.existing ? "Change a system to tell" : "Add a system to tell"} | Administration`,
    },
  ];
}

const PERMISSION = () => menuPermission("/admin/integrations/webhooks");

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, PERMISSION());
  const { webhooks } = (await loadSettings(services.db, services.siteName)).webhooks;
  const found = isNew(params) ? null : webhooks.find((w) => w.id === params.webhookId);
  if (!isNew(params) && !found) throw data("Page not found", { status: 404 });
  const saved = new URL(request.url).searchParams.get("saved");
  let savedChange: string | null = null;
  if (saved && /^[0-9a-f-]{36}$/.test(saved)) {
    const [row] = await services.db
      .select({ id: settingChanges.id })
      .from(settingChanges)
      .where(eq(settingChanges.id, saved))
      .limit(1);
    savedChange = row?.id ?? null;
  }
  const log = found ? await deliveryLog(services, found.id) : [];
  return {
    existing: Boolean(found),
    webhook: found ?? null,
    id: found?.id ?? crypto.randomUUID(),
    secret: found ? await secretHint(services.db, found.id) : null,
    log: log.map((l) => ({ ...l, at: l.at.toISOString() })),
    saved: new URL(request.url).searchParams.has("saved") ? { changeId: savedChange } : null,
  };
}

/** The webhook as typed, over the one being changed. */
function typed(form: FormData, id: string, was: Webhook | null): Webhook {
  const chosen = form.getAll("events").map(String);
  return {
    id,
    name: String(form.get("name") ?? "").trim(),
    url: String(form.get("url") ?? "").trim(),
    events: EVENT_TYPES.filter((e) => chosen.includes(e)),
    on: was?.on ?? false,
  };
}

type Result =
  | { stage: "preview"; preview: PreviewData; values: Webhook }
  | { stage: "errors"; errors: Record<string, string>; values?: Webhook }
  | { stage: "made"; name: string; id: string; secret: string; changeId: string | null; replaced?: boolean }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor, access } = await requireStaff(services, request, PERMISSION());
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const { webhooks } = (await loadSettings(services.db, services.siteName)).webhooks;
  const was = isNew(params) ? null : (webhooks.find((w) => w.id === params.webhookId) ?? null);
  if (!isNew(params) && !was) throw data("Page not found", { status: 404 });
  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    if (r.ok && isNew(params)) throw redirect(WEBHOOKS_TAB);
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
    if (r.secret && r.webhook)
      return data<Result>({
        stage: "made",
        name: r.webhook.name,
        id: r.webhook.id,
        secret: r.secret,
        changeId: r.changeId,
      });
    throw redirect(`${webhookPath(String(form.get("webhookId") ?? ""))}?saved=${r.changeId ?? ""}`);
  }
  if (was && intent === "replace") {
    const secret = await replaceSecret(services, actor, was);
    return data<Result>({
      stage: "made",
      name: was.name,
      id: was.id,
      secret,
      changeId: null,
      replaced: true,
    });
  }
  if (was && intent === "test") {
    const r = await sendTest(services, actor, was);
    // A send the other system didn't take is still an answer to this request: with an error status the page
    // wouldn't read its data again, so the list and the delivery log would go on showing the send before.
    return data<Result>({ stage: "done", ok: r.ok, message: r.message });
  }
  if (was && intent === "again") {
    const messageId = String(form.get("messageId") ?? "");
    if (!/^msg_[0-9a-f]{32}$/.test(messageId))
      return data<Result>(
        { stage: "done", ok: false, message: "That message could not be found." },
        { status: 404 },
      );
    const r = await sendAgain(services, actor, was, messageId);
    // A send the other system didn't take is still an answer to this request: with an error status the page
    // wouldn't read its data again, so the list and the delivery log would go on showing the send before.
    return data<Result>({ stage: "done", ok: r.ok, message: r.message });
  }
  const id = was?.id ?? String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id) || (!was && webhooks.some((w) => w.id === id)))
    return data<Result>(
      { stage: "errors", errors: { _: "Open Add a system to tell again." } },
      { status: 400 },
    );
  const values = typed(form, id, was);
  const one = webhookSchema.safeParse(values);
  if (!one.success) {
    const errors: Record<string, string> = {};
    for (const i of one.error.issues) errors[String(i.path[0] ?? "_")] ??= i.message;
    return data<Result>({ stage: "errors", errors, values }, { status: 400 });
  }
  const after = was ? webhooks.map((w) => (w.id === id ? one.data : w)) : [...webhooks, one.data];
  const p = await previewWebhooks(services, after, { webhookId: id });
  if (!p.ok) return data<Result>({ stage: "errors", errors: p.errors, values }, { status: 400 });
  return data<Result>({ stage: "preview", preview: p.preview, values: one.data });
}

const EVENT_NOTES: Partial<Record<EventType, string>> = {
  "course.failed": "Sent for each failed attempt; the learner may have attempts left.",
  "certificate.expiring": "Sent once, when it comes within the days set for the Certificate expiring email.",
  "purchase.paid": "Only when the site sells courses (Integrations, Sell courses).",
  "purchase.refunded": "Sent for each refund, saying whether the whole payment is now refunded.",
  "person.deleted": "Carries only the person's id.",
};

type LogRow = Route.ComponentProps["loaderData"]["log"][number];

function DeliveryLog({ log, name }: { log: LogRow[]; name: string }) {
  const busy = useNavigation().state !== "idle";
  return (
    <section
      aria-labelledby="log-h"
      className="k-tablecard rounded-xl border border-(--tedge) bg-(--tile)"
      data-webhook-log=""
    >
      <div className="k-ch">
        <div className="min-w-0">
          <h2 id="log-h" className="k-ct">
            Delivery log
          </h2>
          <p className="k-cs">Each send in the last {LOG_DAYS} days, newest first.</p>
        </div>
      </div>
      {log.length === 0 ? (
        <p className="k-empty">Nothing has been sent yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="k-table w-full">
            <caption className="sr-only">Sends to {name}</caption>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Event</th>
                <th scope="col">Result</th>
                <th scope="col">Response code</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {log.map((l) => (
                <tr key={l.id} data-log-row={l.event}>
                  <td className="whitespace-nowrap">{when(l.at)}</td>
                  <td>
                    <code className="font-mono">{l.event}</code>
                    {l.how !== "auto" && (
                      <span className="k-hint block">{l.how === "test" ? "Test" : "Sent again"}</span>
                    )}
                  </td>
                  <td>
                    {l.ok ? <Tag tone="ok">Delivered</Tag> : <Tag tone="warn">Not delivered</Tag>}
                    {!l.ok && <span className="block text-sm">{l.result}</span>}
                  </td>
                  <td>{l.code ?? "No answer"}</td>
                  <td>
                    {l.event !== TEST_EVENT && l.status && (
                      <Form method="post">
                        <input type="hidden" name="intent" value="again" />
                        <input type="hidden" name="messageId" value={l.messageId} />
                        <button type="submit" className="k-btn k-btn-alt k-btn-sm" disabled={busy}>
                          Send again
                          <span className="sr-only">
                            : {l.event} from {when(l.at)}
                          </span>
                        </button>
                      </Form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type Errors = Record<string, string>;

/** The webhook's fields, where it goes and the events it gets: as cards on its page, plain in the pop-up. */
function WebhookFields({
  values,
  errors,
  plain,
}: {
  values: Webhook | null;
  errors: Errors;
  plain?: boolean;
}) {
  const err = (k: string) =>
    errors[k] ? (
      <p id={`${k}-error`} className="k-err">
        {errors[k]}
      </p>
    ) : null;
  const describedBy = (k: string, hint: string) => (errors[k] ? `${k}-error ${hint}` : hint);
  const invalid = (k: string) => (errors[k] ? true : undefined);
  const chosen = new Set<string>(values?.events ?? ["course.completed"]);
  const box = plain ? "min-w-0" : "rounded-xl border border-(--tedge) bg-(--tile)";
  const legend = plain
    ? "float-left w-full pb-2 font-semibold"
    : "k-ct float-left w-full px-[18px] pt-[15px] pb-2";
  const body = plain ? "clear-left" : "k-cb clear-left";
  return (
    <>
      <fieldset className={box}>
        <legend className={legend}>Where it goes</legend>
        <div className={`${body} space-y-3`}>
          <div className="space-y-1">
            <label htmlFor="name" className="k-label">
              Name
            </label>
            <input
              id="name"
              name="name"
              type="text"
              className="k-field"
              defaultValue={values?.name ?? ""}
              aria-invalid={invalid("name")}
              aria-describedby={describedBy("name", "name-help")}
            />
            <p id="name-help" className="k-hint">
              Shown to you here, such as the name of the system it tells.
            </p>
            {err("name")}
          </div>
          <div className="space-y-1">
            <label htmlFor="url" className="k-label">
              Receiving address
            </label>
            <input
              id="url"
              name="url"
              type="url"
              inputMode="url"
              className="k-field"
              defaultValue={values?.url ?? ""}
              aria-invalid={invalid("url")}
              aria-describedby={describedBy("url", "url-help")}
            />
            <p id="url-help" className="k-hint">
              The address the other system gives you for webhooks, starting https://. It must be on the public
              internet. The site doesn't follow redirects, so give the final address.
            </p>
            {err("url")}
          </div>
        </div>
      </fieldset>
      <fieldset className={box} aria-describedby={errors.events ? "events-error" : undefined}>
        <legend className={legend}>Events it gets</legend>
        <div className={`${body} space-y-1`}>
          {EVENT_TYPES.map((e) => (
            <label key={e} className="flex min-h-11 items-start gap-3">
              <input
                type="checkbox"
                className="k-check mt-0.5"
                name="events"
                value={e}
                defaultChecked={chosen.has(e)}
                aria-describedby={EVENT_NOTES[e] ? `note-${e.replace(".", "-")}` : undefined}
              />
              <span>
                <strong className="font-semibold">{EVENTS[e]}</strong>{" "}
                <code className="font-mono text-sm text-(--tx2)">{e}</code>
                {EVENT_NOTES[e] && (
                  <span id={`note-${e.replace(".", "-")}`} className="k-hint block">
                    {EVENT_NOTES[e]}
                  </span>
                )}
              </span>
            </label>
          ))}
          {err("events")}
        </div>
      </fieldset>
    </>
  );
}

const fieldErrorsOf = (errors: Errors) =>
  Object.keys(errors).filter((k) => ["name", "url", "events"].includes(k));

export default function WebhookPage(props: Route.ComponentProps) {
  return props.loaderData.existing ? <ChangeWebhook {...props} /> : <AddWebhook {...props} />;
}

/**
 * Add a system to tell: the shared pop-up over Tell other systems, with the same fields and steps as before (Preview
 * the change, Save, then its signing secret shown once). The secret's box closes only on purpose, and closing it
 * goes on to the new system chosen in the list.
 */
function AddWebhook({ loaderData, actionData }: Route.ComponentProps) {
  const { id } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const values = (result?.stage === "errors" || result?.stage === "preview" ? result.values : null) ?? null;
  const errors = result?.stage === "errors" ? result.errors : {};
  const fieldErrors = fieldErrorsOf(errors);
  if (result?.stage === "made" && !result.replaced) {
    // On to Tell other systems with it chosen, where it is tested and switched on.
    const listed = `${WEBHOOKS_TAB}?sel=${result.id}&added=1`;
    return (
      <RoutePopup title="Copy the signing secret" back={listed} keepOpenOnOutsideClick>
        <div data-webhook-page="">
          <NewSecret name={result.name} secret={result.secret} />
        </div>
        <div className="k-dlg-f">
          {result.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="changeId" value={result.changeId} />
              <button type="submit" className={`${secondaryButton} w-full`} disabled={busy}>
                Undo adding it
              </button>
            </Form>
          )}
          <Link className="k-btn k-btn-pri" to={listed} replace>
            Go on to {result.name} in Tell other systems
          </Link>
        </div>
      </RoutePopup>
    );
  }
  return (
    <RoutePopup title="Add a system to tell" back={WEBHOOKS_TAB}>
      <div className="space-y-3" data-webhook-page="">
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
            {fieldErrors.length
              ? "Some details need changing before the change can be previewed."
              : Object.values(errors).join(" ")}
          </p>
        )}
        {result?.stage === "preview" && <PreviewCard preview={result.preview} />}
        <Form
          method="post"
          className="space-y-4"
          noValidate
          autoComplete="off"
          key={JSON.stringify(values) + (result?.stage ?? "")}
        >
          <input type="hidden" name="intent" value="preview" />
          <input type="hidden" name="id" value={id} />
          <WebhookFields values={values} errors={errors} plain />
          <p className="k-hint">
            Once it is saved, the site makes this system's signing secret and shows it once. Give it to
            whoever runs the other system, send a test event, then switch it on from Tell other systems.
          </p>
          <div className="k-dlg-f">
            <RoutePopupClose />
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Preview the change
            </button>
          </div>
        </Form>
      </div>
    </RoutePopup>
  );
}

/** Change a system to tell: its page, with its signing secret and delivery log. */
function ChangeWebhook({ loaderData, actionData }: Route.ComponentProps) {
  const { webhook, id, secret, log, saved } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const values: Webhook | null =
    (result?.stage === "errors" || result?.stage === "preview" ? result.values : null) ?? webhook;
  const errors = result?.stage === "errors" ? result.errors : {};
  const title = "Change a system to tell";
  const fieldErrors = fieldErrorsOf(errors);
  return (
    <div className="k-page st-page st-page-wide space-y-3" data-webhook-page="">
      <PhoneHead title={title} sub={SUB} />
      {saved && (
        <div className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3">
          <p role="status">
            {saved.changeId ? "Saved. It is listed in the change history, where it can be undone." : "Saved."}
          </p>
          {saved.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="changeId" value={saved.changeId} />
              <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                Undo
              </button>
            </Form>
          )}
        </div>
      )}
      {result?.stage === "made" && result.replaced && (
        <NewSecret name={result.name} secret={result.secret} replaced />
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
          {fieldErrors.length
            ? "Some details need changing before the change can be previewed."
            : Object.values(errors).join(" ")}
        </p>
      )}
      {result?.stage === "preview" && <PreviewCard preview={result.preview} />}
      <div className="grid items-start gap-3 2xl:grid-cols-2">
        <Form
          method="post"
          className="min-w-0 space-y-3"
          noValidate
          autoComplete="off"
          key={JSON.stringify(values) + (result?.stage ?? "")}
        >
          <input type="hidden" name="intent" value="preview" />
          <input type="hidden" name="id" value={id} />
          <WebhookFields values={values} errors={errors} />
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Preview the change
            </button>
            <Link className={secondaryButton} to={WEBHOOKS_TAB}>
              Back to Tell other systems
            </Link>
          </div>
        </Form>
        {webhook && (
          <div className="min-w-0 space-y-3">
            <section aria-labelledby="secret-h" className="rounded-xl border border-(--tedge) bg-(--tile)">
              <div className="k-ch">
                <div className="min-w-0">
                  <h2 id="secret-h" className="k-ct">
                    Signing secret
                  </h2>
                </div>
                {webhook.on ? <Tag tone="ok">On</Tag> : <Tag>Off</Tag>}
              </div>
              <div className="k-cb space-y-2">
                <p data-webhook-secret="">
                  {secret
                    ? `Ending ${secret.hint}, made ${when(secret.at)}`
                    : "None. Make one before switching it on."}
                </p>
                <p className="k-hint">
                  The receiving system uses it to check each message came from this site. It is shown only
                  once, when it is made. A new one doesn't stop the old one at once: both sign every message
                  for 24 hours.
                </p>
                <p className="k-hint" data-remove-why="">
                  To switch {webhook.name} on or off, or remove it, choose it on Tell other systems.
                  {webhook.on ? " It must be switched off before it can be removed." : ""}
                </p>
              </div>
              <div className="k-cf k-cf-start">
                {secret ? (
                  // A new secret asks first, in the shared pop-up: the old one stops signing in 24 hours.
                  <Popup
                    label={
                      <>
                        Replace the secret<span className="sr-only"> for {webhook.name}</span>
                      </>
                    }
                    openerClassName="k-btn k-btn-alt"
                    disabled={busy}
                    title={`Make a new signing secret for ${webhook.name}?`}
                  >
                    <p>The old one stops signing messages in 24 hours.</p>
                    <Form method="post">
                      <input type="hidden" name="intent" value="replace" />
                      <PopupActions>
                        <button type="submit" className="k-btn k-btn-bad" disabled={busy}>
                          Make a new secret
                        </button>
                      </PopupActions>
                    </Form>
                  </Popup>
                ) : (
                  <Form method="post">
                    <input type="hidden" name="intent" value="replace" />
                    <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                      Make a secret<span className="sr-only"> for {webhook.name}</span>
                    </button>
                  </Form>
                )}
                {secret && (
                  <Form method="post">
                    <input type="hidden" name="intent" value="test" />
                    <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                      Send a test event<span className="sr-only"> to {webhook.name}</span>
                    </button>
                  </Form>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
      {webhook && <DeliveryLog log={log} name={webhook.name} />}
    </div>
  );
}
