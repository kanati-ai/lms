import { useEffect, useMemo, useRef, useState } from "react";
import { data, Form, Link, useLocation, useNavigation } from "react-router";
import { PhoneHead, Tag } from "~/components/kanati";
import { AskFirst } from "~/components/popup";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  onOff,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSelect,
  SettingSwitch,
  SettingsForm,
  SettingTextArea,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { applyChange, loadSettings, previewChange } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { breakAfterSlashes, whenInWords } from "~/integrations/page-parts";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import {
  CONNECT_FIRST,
  CURRENCIES,
  currencyKeys,
  KEY_PERMISSIONS,
  type PaymentsSettings,
  paymentsLabels,
  paymentsValue,
  START_NOW_TEXT,
  VAT_CHOICES,
  type VatChoice,
  WEBHOOK_EVENTS,
  WEBHOOK_PATH,
} from "../config";
import { needsCounts } from "../list.server";
import { ProviderError } from "../provider";
import { providerFor } from "../purchases.server";
import {
  checkEntered,
  commitPending,
  dropPending,
  holdPending,
  keyMode,
  lastMessageAt,
  pendingFor,
  removeSecrets,
  secretHints,
} from "../secrets.server";
import type { Route } from "./+types/payments";

/**
 * Settings, Integrations, Sell courses (decisions 42 and 47): selling courses through the site's own Stripe account.
 * A settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form"): its settings are
 * listed in words in the Changes panel before they are saved, and saved through the change history with undo.
 * The restricted key and webhook secret are rows of the form too, but they are kept encrypted, shown only by
 * their last four characters, recorded as entered or removed, and never undone.
 */

const TITLE = "Sell courses";
const SUB = "Settings";

export const handle: FrameHandle = {
  title: TITLE,
  guides: ["ADM-INT-HT-01", "ADM-INT-RF-01"],
  frame: {
    title: "heading",
    sub: () => SUB,
    trail: () => integrationsTrail(),
    panel: () => changesPanel(),
    panelStarts: "folded",
  },
};

export function meta() {
  return [{ title: `${TITLE} | Integrations | Administration` }];
}

const PERMISSION = () => menuPermission("/admin/integrations/payments");

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, PERMISSION());
  const settings = await loadSettings(services.db, services.siteName);
  const hints = await secretHints(services.db);
  return {
    payments: settings.payments,
    hints,
    mode: await keyMode(services.db, services.secret),
    lastMessage: await lastMessageAt(services.db),
    // Payments confirmed only by asking Stripe this week, with no message of its own: Stripe's messages have stopped.
    silent: (await needsCounts(services.db, new Date())).silent,
    webhookURL: `${services.baseURL.replace(/\/$/, "")}${WEBHOOK_PATH}`,
  };
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Record<string, string>; lines: Line[] }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string }
  | { stage: "check"; ok: boolean; lines: string[] };

// A switch sends "on"; "yes" is what the page sent before it became a settings form.
const isOn = (v: FormDataEntryValue | null) => v === "on" || v === "yes";

const valuesFrom = (form: FormData): PaymentsSettings => ({
  selling: isOn(form.get("selling")),
  currency: String(form.get("currency") ?? "gbp") as PaymentsSettings["currency"],
  vat: String(form.get("vat") ?? "including") as VatChoice,
  stripeTax: isOn(form.get("stripeTax")),
  startNow: isOn(form.get("startNow")),
  buyText: String(form.get("buyText") ?? ""),
});

/** The settings as the page holds them: every value as words. The key and secret are only ever what is typed. */
const held = (p: PaymentsSettings): Record<string, string> => ({
  selling: p.selling ? "on" : "",
  stripeKey: "",
  webhookSecret: "",
  currency: p.currency,
  vat: p.vat,
  stripeTax: p.stripeTax ? "on" : "",
  startNow: p.startNow ? "on" : "",
  buyText: p.buyText,
});

/**
 * The two values copied from Stripe, named for what they are. Stripe's own terms (restricted key, webhook signing
 * secret) are explained in each row's help, so the reader can match them to what Stripe shows.
 */
const KEY_LABEL = "Stripe key for this site";
const SECRET_LABEL = "Signing secret for Stripe's messages";

/** A country Stripe gives as a two-letter code, by its name: "GB" is "United Kingdom". */
function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en-GB"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** A restricted key's mode from how it starts, in words; nothing for anything else. */
const modeWords = (key: string) =>
  key.startsWith("rk_live_")
    ? ", live: real money will be taken"
    : key.startsWith("rk_test_")
      ? ", test mode: no real money is taken"
      : "";

/** What each setting is called on its row and in the list of changes, and its value in words. */
function fieldsFor(hints: { key: { hint: string } | null; webhook: { hint: string } | null }): SettingFields {
  const value = (k: keyof PaymentsSettings) => (v: string) =>
    paymentsValue(k, k === "selling" || k === "stripeTax" || k === "startNow" ? v === "on" : v);
  return {
    selling: {
      label: "Learners can buy courses, paid through Stripe",
      inChanges: paymentsLabels.selling,
      words: onOff,
    },
    stripeKey: {
      label: KEY_LABEL,
      words: (v) =>
        v.trim()
          ? `Entered, ending ${v.trim().slice(-4)}${modeWords(v.trim())}`
          : hints.key
            ? `Ending ${hints.key.hint}`
            : "Not entered",
    },
    webhookSecret: {
      label: SECRET_LABEL,
      words: (v) =>
        v.trim()
          ? `Entered, ending ${v.trim().slice(-4)}`
          : hints.webhook
            ? `Ending ${hints.webhook.hint}`
            : "Not entered",
    },
    currency: { label: paymentsLabels.currency, words: value("currency") },
    vat: { label: paymentsLabels.vat, words: value("vat") },
    stripeTax: {
      label: "Let Stripe work out the tax for each buyer (Stripe Tax)",
      inChanges: paymentsLabels.stripeTax,
      words: onOff,
    },
    startNow: { label: paymentsLabels.startNow, words: onOff },
    buyText: {
      label: "Text shown above Buy (optional)",
      inChanges: paymentsLabels.buyText,
      words: value("buyText"),
    },
  };
}

const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor, access } = await requireStaff(services, request, PERMISSION());
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const db = services.db;
  if (intent === "undo") {
    const r = await undoAnyChange(db, actor, access, String(form.get("changeId")), services.siteName);
    return data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  if (intent === "cancel") {
    await dropPending(db);
    return data<Result>({ stage: "done", ok: true, message: "Nothing was changed." });
  }
  if (intent === "disconnect") {
    const current = (await loadSettings(db, services.siteName)).payments;
    // Selling stops first: it can't go on without Stripe.
    if (current.selling)
      await applyChange(
        db,
        actor,
        "payments",
        { ...current, selling: false },
        { siteName: services.siteName },
      );
    await removeSecrets(db, actor);
    return data<Result>({
      stage: "done",
      ok: true,
      message:
        "Stripe is disconnected and selling is switched off. The Stripe key and the signing secret are removed from this site.",
    });
  }
  if (intent === "check") {
    const provider = await providerFor(db, services.secret);
    if (!provider)
      return data<Result>({
        stage: "check",
        ok: false,
        lines: [
          "There is no Stripe key to check yet. Enter one under Your Stripe account and save it first.",
        ],
      });
    const mode = await keyMode(db, services.secret);
    const lines: string[] = [];
    try {
      const account = await provider.readAccount();
      lines.push(
        `The key works. It belongs to the Stripe account ${account.name}${account.country ? ` (${countryName(account.country)})` : ""}.`,
      );
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (error.kind === "unreachable")
        return data<Result>({
          stage: "check",
          ok: false,
          lines: [
            "This site couldn't reach Stripe. It may be a short break in Stripe's service or in this site's internet connection: try again in a few minutes.",
          ],
        });
      if (error.kind === "refused")
        return data<Result>({
          stage: "check",
          ok: false,
          lines: [
            "Stripe didn't accept the saved key. Check that it was copied in full and hasn't been deleted in Stripe, then enter it again.",
          ],
        });
      lines.push(
        "The key works, but it isn't allowed to read the account's name, so the name can't be shown here. Payments still work.",
      );
    }
    lines.push(
      mode === "test"
        ? "It is a test key, so no real money is taken."
        : "It is a live key, so buyers pay real money.",
    );
    const tax = await provider.taxReady().catch(() => null);
    const p = (await loadSettings(db, services.siteName)).payments;
    lines.push(
      tax === true
        ? "Stripe Tax (Stripe working out the tax for each buyer) is set up in this account."
        : tax === false
          ? `Stripe Tax (Stripe working out the tax for each buyer) is not set up in this account.${p.stripeTax ? " Set it up in Stripe before selling, or switch Stripe Tax off on this page." : ""}`
          : "This site can't tell whether Stripe Tax is set up, because the key isn't allowed to read the tax settings. To check, give the key the Tax Settings: Read permission in Stripe.",
    );
    return data<Result>({ stage: "check", ok: true, lines });
  }
  const values = valuesFrom(form);
  const shown = held(values);
  // What was typed is checked first. The page's own form always sends both fields, even empty; the Save of the
  // changes to check, shown before scripts load, sends neither, and saves what was held then.
  const typedHere = form.has("stripeKey") || form.has("webhookSecret");
  const entered = {
    key: String(form.get("stripeKey") ?? "").trim() || undefined,
    webhook: String(form.get("webhookSecret") ?? "").trim() || undefined,
  };
  const typed = checkEntered(entered);
  if (!typed.ok)
    return data<Result>({ stage: "errors", values: shown, errors: typed.errors }, { status: 400 });
  const hints = await secretHints(db);
  const pendingBefore = typedHere ? null : await pendingFor(db, services.secret, actor.id as string);
  const willConnect = Boolean(
    (entered.key || hints.key || pendingBefore?.key) &&
      (entered.webhook || hints.webhook || pendingBefore?.webhook),
  );
  if (values.selling && !willConnect)
    return data<Result>(
      {
        stage: "errors",
        values: shown,
        errors: {
          selling: CONNECT_FIRST,
        },
      },
      { status: 400 },
    );
  const p = await previewChange(db, "payments", values, services.siteName);
  if (!p.ok) return data<Result>({ stage: "errors", values: shown, errors: p.errors }, { status: 400 });
  if (intent === "apply") {
    // What this person typed goes into place first (encrypted, recorded as entered), then the settings. A key
    // held from the changes to check before scripts loaded is used when nothing was typed here.
    if (typedHere) await holdPending(db, services.secret, actor.id as string, entered);
    const moved = await commitPending(db, services.secret, actor);
    const r = await applyChange(db, actor, "payments", values, { siteName: services.siteName });
    if (!r.ok) return data<Result>({ stage: "errors", values: shown, errors: r.errors }, { status: 400 });
    const parts = [
      r.changeId
        ? "Your Sell courses settings are saved."
        : moved.key || moved.webhook
          ? ""
          : "Nothing had changed, so nothing was saved.",
    ];
    if (moved.key) parts.push("The Stripe key is saved.");
    if (moved.webhook) parts.push("The signing secret is saved.");
    return data<Result>({ stage: "saved", changeId: r.changeId, message: parts.filter(Boolean).join(" ") });
  }
  // Sent before the page's scripts loaded: what will change, to check before saving. Any key and secret are held
  // as pending (encrypted, never sent back to the page) until Save.
  await holdPending(db, services.secret, actor.id as string, entered);
  const fields = fieldsFor(hints);
  const lines: Line[] = describeChanges(
    fields,
    held(p.before as PaymentsSettings),
    held(p.after as PaymentsSettings),
  );
  const pending = await pendingFor(db, services.secret, actor.id as string);
  const before = await keyMode(db, services.secret);
  if (pending.key) {
    lines.push({
      label: KEY_LABEL,
      before: hints.key ? `Ending ${hints.key.hint}` : "Not entered",
      after: `Entered, ending ${pending.key.hint}`,
    });
    if (pending.key.mode && before !== pending.key.mode) {
      const words = (m: string | null) =>
        m === "live"
          ? "Live: real money is taken"
          : m === "test"
            ? "Test mode: no real money is taken"
            : "No key";
      lines.push({ label: "Mode", before: words(before), after: words(pending.key.mode) });
    }
  }
  if (pending.webhook)
    lines.push({
      label: SECRET_LABEL,
      before: hints.webhook ? `Ending ${hints.webhook.hint}` : "Not entered",
      after: `Entered, ending ${pending.webhook.hint}`,
    });
  return data<Result>({ stage: "preview", values: held(p.after as PaymentsSettings), lines });
}

/** A key or secret, typed into a field that never shows it. */
function SecretField({ placeholder }: { placeholder: string }) {
  const c = useSettingControl();
  return (
    <input
      id={c.id}
      name={c.name}
      type="password"
      autoComplete="new-password"
      className="k-field st-text"
      value={c.value}
      placeholder={placeholder}
      aria-describedby={c.describedBy}
      aria-invalid={c.invalid ? true : undefined}
      onChange={(e) => c.set(e.target.value)}
    />
  );
}

/** VAT: one of three, each a sentence, so a radio button each under the row's name. */
function VatChoices() {
  const c = useSettingControl();
  return (
    <div role="radiogroup" aria-labelledby={c.labelId} aria-describedby={c.describedBy} className="w-full">
      {(Object.keys(VAT_CHOICES) as VatChoice[]).map((v) => (
        <label key={v} className="flex min-h-11 items-center gap-3">
          <input
            type="radio"
            name={c.name}
            value={v}
            checked={c.value === v}
            onChange={() => c.set(v)}
            className="k-check"
            aria-invalid={c.invalid ? true : undefined}
          />
          <span>{VAT_CHOICES[v]}</span>
        </label>
      ))}
    </div>
  );
}

export default function PaymentsTab({ loaderData, actionData }: Route.ComponentProps) {
  const { hints, mode, lastMessage, silent, webhookURL, payments } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const [copied, setCopied] = useState(false);
  const isConnected = Boolean(hints.key && hints.webhook);
  const fields = useMemo(() => fieldsFor(hints), [hints]);
  const saved = useMemo(() => held(payments), [payments]);
  const draft = useSettingsDraft({
    fields,
    saved,
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeId ? (
            <>
              {result.message} It is in the <Link to="/admin/history">change history</Link>.
            </>
          ) : (
            result.message
          ),
        }
      : result?.stage === "done"
        ? { ok: result.ok, message: result.message }
        : null;
  const location = useLocation();
  // Go live, on the Integrations home and elsewhere, leads here: its section is marked and brought into view.
  const arrived = new URLSearchParams(location.search).get("go") === "live";
  const goLive = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!arrived || !goLive.current) return;
    goLive.current.scrollIntoView({ block: "start" });
    goLive.current.focus({ preventScroll: true });
  }, [arrived]);
  const testMark = mode === "test" && (
    <Tag tone="warn" dot>
      Test mode: no real money is taken
    </Tag>
  );
  const keyRow = (
    <SettingRow
      field="stripeKey"
      help="This is a restricted key: a key made in your Stripe account that lets this site do only what it needs. It starts rk_test_ for test mode or rk_live_ for real payments. Leave this empty to keep the saved one. A full secret key (starting sk_) is refused, because it could do anything in your Stripe account."
    >
      <SecretField placeholder={hints.key ? `Saved, ending ${hints.key.hint}` : "rk_test_… or rk_live_…"} />
    </SettingRow>
  );
  const secretRow = (
    <SettingRow
      field="webhookSecret"
      help="Stripe sends this site a short message after each payment, refund and dispute (Stripe calls this a webhook). The signing secret lets this site check that each message came from Stripe. It starts whsec_. Leave this empty to keep the saved one."
    >
      <SecretField placeholder={hints.webhook ? `Saved, ending ${hints.webhook.hint}` : "whsec_…"} />
    </SettingRow>
  );
  return (
    <div className="k-page st-page" data-payments-tab="">
      <PhoneHead title={TITLE} sub={SUB} />
      <p className="st-lead">
        Learners buy courses on Stripe's payment page, and the money goes straight into your own Stripe
        account.{" "}
        <span data-selling-now="">
          {payments.selling
            ? "Selling is on: learners can buy any course that has a price."
            : isConnected
              ? "Stripe is connected, but selling is switched off. Switch it on under Selling courses when you are ready."
              : "Selling is off until you connect Stripe and switch it on here."}
        </span>
      </p>
      {testMark && <p className="mb-3">{testMark}</p>}
      {result?.stage === "preview" && (
        <div data-payments-preview="">
          <ChangesToCheck lines={result.lines} cancelTo="/admin/integrations/payments">
            {/* The key and secret stay held on the site; only the settings are sent again. */}
            <HiddenValues
              values={Object.fromEntries(
                Object.entries(result.values).filter(([k]) => k !== "stripeKey" && k !== "webhookSecret"),
              )}
            />
          </ChangesToCheck>
        </div>
      )}
      {/* The forms behind the Stripe account's own buttons, which sit among the form's rows. */}
      <Form method="post" id="pay-check" hidden>
        <input type="hidden" name="intent" value="check" />
      </Form>
      <Form method="post" id="pay-disconnect" hidden>
        <input type="hidden" name="intent" value="disconnect" />
      </Form>
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
      >
        <SettingGroup title="Selling courses">
          <SettingRow
            field="selling"
            help={`${
              payments.selling
                ? "It is on now: learners can buy courses."
                : isConnected
                  ? "It is off now: switch it on to let learners buy courses."
                  : "It is off now, and can be switched on once Stripe is connected below."
            } A course is on sale once it has a price, set in the course builder under Publish. The money goes straight into your Stripe account.`}
          >
            <SettingSwitch />
          </SettingRow>
        </SettingGroup>

        {/* Go live: what taking real payments needs, in steps, with the two boxes it needs. Marked when someone
            arrives from a Go live button. */}
        <div
          id="go-live"
          ref={goLive}
          tabIndex={-1}
          className="st-golive"
          data-go-live=""
          data-arrived={arrived ? "" : undefined}
        >
          {mode === "test" ? (
            <SettingGroup title="Go live: take real payments">
              <SettingNote>
                <p>
                  Sell courses is in test mode. Buyers go through Stripe's payment page, but no card is
                  charged and no money reaches your account. To start taking real payments:
                </p>
                <ol className="mt-1 list-decimal space-y-2 pl-5" data-go-live-steps="">
                  <li>
                    Sign in to your Stripe account and leave test mode. Stripe may first ask you to finish
                    setting up the account, with your organisation's details and bank account.
                  </li>
                  <li>
                    Make a live restricted key with the same permissions as your test key (they are listed
                    under "How to connect a Stripe account", below). A live key starts rk_live_.
                  </li>
                  <li>
                    While still in live mode, add the webhook again, to the same address and with the same
                    events, and copy its signing secret. Live mode has a signing secret of its own.
                  </li>
                  <li>
                    Paste the live key and the live signing secret into the two boxes below. Press Review and
                    save, check the list of changes, and save them. From then on, buyers pay real money into
                    your Stripe account.
                  </li>
                </ol>
                {!payments.selling && (
                  <p className="mt-2">
                    Selling is switched off at the moment. Switch it on under Selling courses when you are
                    ready to sell.
                  </p>
                )}
              </SettingNote>
              {keyRow}
              {secretRow}
            </SettingGroup>
          ) : arrived ? (
            <p className={`k-note mb-3 ${mode === "live" ? "k-note-ok" : ""}`} data-go-live-note="">
              {mode === "live"
                ? "Sell courses is live already: buyers pay real money into your Stripe account."
                : "To go live, first connect your Stripe account: follow the steps under Your Stripe account, below. You can start with a test key, or go straight to a live one."}
            </p>
          ) : null}
        </div>

        <SettingGroup title="Your Stripe account">
          <SettingNote>
            <p className="mb-1">
              {isConnected ? (
                <Tag tone="ok" dot>
                  Connected
                </Tag>
              ) : (
                <Tag dot>Not connected</Tag>
              )}
            </p>
            <dl className="k-gtk">
              <div>
                <dt>Mode</dt>
                <dd>
                  {mode === "test"
                    ? "Test mode: buyers go through Stripe's payment page, but no real money is taken."
                    : mode === "live"
                      ? "Live: buyers pay real money."
                      : "No key is saved yet."}
                </dd>
              </div>
              <div>
                <dt>Saved Stripe key</dt>
                <dd>
                  {hints.key
                    ? `Ending ${hints.key.hint}, entered on ${longDay(hints.key.at)}.`
                    : "None saved yet."}
                </dd>
              </div>
              <div>
                <dt>Saved signing secret</dt>
                <dd>
                  {hints.webhook
                    ? `Ending ${hints.webhook.hint}, entered on ${longDay(hints.webhook.at)}.`
                    : "None saved yet."}
                </dd>
              </div>
              <div>
                <dt>Last message from Stripe</dt>
                <dd data-last-message="">
                  {silent > 0
                    ? `${lastMessage ? `None since ${whenInWords(lastMessage)}` : "None has arrived yet"}. ${
                        silent === 1
                          ? "A payment since then was confirmed only by asking Stripe"
                          : `${silent} payments since then were confirmed only by asking Stripe`
                      }, so Stripe's messages aren't reaching this site.`
                    : lastMessage
                      ? `${whenInWords(lastMessage)}. Stripe's messages are reaching this site.`
                      : "None has arrived yet. Stripe sends one after each payment, so this fills in after the first."}
                </dd>
              </div>
            </dl>
          </SettingNote>
          <SettingRow
            label="Check the Stripe connection"
            help="Asks Stripe which account the saved key belongs to, whether it is a test or a live key, and whether Stripe Tax is set up."
          >
            <button type="submit" form="pay-check" className="k-btn k-btn-alt" disabled={busy || !hints.key}>
              Check the Stripe connection
            </button>
          </SettingRow>
          {result?.stage === "check" && (
            <div
              role="status"
              className={`k-note mx-3 mb-3 ${result.ok ? "k-note-ok" : "k-note-bad"}`}
              data-connection-check=""
            >
              <ul className="space-y-1">
                {result.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          <SettingNote>
            <details className="st-more" open={!isConnected}>
              <summary>How to connect a Stripe account, or change to another</summary>
              <ol className="mt-1 list-decimal space-y-2 pl-5">
                <li>
                  In your Stripe account,{" "}
                  <a
                    href="https://dashboard.stripe.com/apikeys"
                    target="_blank"
                    rel="noreferrer"
                    className="k-lnk"
                  >
                    make a restricted key<span className="sr-only"> (opens Stripe in a new tab)</span>
                  </a>{" "}
                  (a key limited to what this site needs) with these permissions, and nothing more:
                  <ul className="mt-1 list-disc space-y-0.5 pl-5" data-key-permissions="">
                    {KEY_PERMISSIONS.map((p) => (
                      <li key={p.resource}>
                        <b>{p.resource}</b>: {p.level} <span>({p.why})</span>
                      </li>
                    ))}
                    <li>
                      <b>Everything else</b>: None
                    </li>
                  </ul>
                </li>
                <li>
                  In Stripe, add a webhook, so that Stripe tells this site after each payment, refund or
                  dispute. Stripe may call it an event destination. Send it to this address:{" "}
                  <code className="wrap-break-word" data-webhook-url="">
                    {breakAfterSlashes(webhookURL)}
                  </code>{" "}
                  <button
                    type="button"
                    className="k-btn k-btn-alt k-btn-sm"
                    onClick={() =>
                      void navigator.clipboard?.writeText(webhookURL).then(() => setCopied(true))
                    }
                  >
                    Copy the webhook address
                  </button>
                  <span role="status" className="sr-only">
                    {copied ? "The webhook address is copied." : ""}
                  </span>{" "}
                  and choose these events, which are the kinds of message this site listens for:
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 font-mono">
                    {WEBHOOK_EVENTS.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </li>
                <li>
                  Paste the key and the webhook's signing secret into the two boxes{" "}
                  {mode === "test" ? "under Go live, above" : "below"}, then save. Both are kept encrypted and
                  are never shown again: this page shows only their last four characters.
                </li>
              </ol>
            </details>
          </SettingNote>
          {mode !== "test" && keyRow}
          {mode !== "test" && secretRow}
          {(hints.key || hints.webhook) && (
            <SettingRow
              label="Disconnect Stripe"
              help="Selling stops, and the Stripe key and the signing secret are removed from this site."
            >
              {/* The box sends the form outside the settings form, as a form can't hold another. */}
              <AskFirst
                label="Disconnect Stripe"
                openerClassName="k-btn k-btn-alt st-risky"
                disabled={busy}
                title="Disconnect Stripe?"
                says="Selling stops, and the Stripe key and the signing secret are removed from this site. To sell again you would paste them in again."
                confirm="Disconnect Stripe"
                form="pay-disconnect"
              />
            </SettingRow>
          )}
        </SettingGroup>

        <SettingGroup title="Prices">
          <SettingRow
            field="currency"
            help="Used for every price unless a course chooses another. A price can't be less than the smallest payment Stripe takes, which is 30p in pounds."
          >
            <SettingSelect
              options={currencyKeys.map((c) => ({
                value: c,
                label: `${CURRENCIES[c].name} (${CURRENCIES[c].symbol})`,
              }))}
            />
          </SettingRow>
          <SettingRow
            field="vat"
            group
            wide
            help="Whether VAT applies, and how, is your organisation's decision. Ask your accountant if you are not sure."
          >
            <VatChoices />
          </SettingRow>
          <SettingRow
            field="stripeTax"
            help="Stripe charges a fee on each payment for this. Set it up in your Stripe account first: Check the Stripe connection says whether it is."
          >
            <SettingSwitch />
          </SettingRow>
        </SettingGroup>

        <SettingGroup title="Before buyers pay">
          <SettingRow
            field="startNow"
            help={`Shows a tick box above Buy: "${START_NOW_TEXT}" Check what your terms and the law where you sell require.`}
          >
            <SettingSwitch />
          </SettingRow>
          <SettingRow field="buyText" wide>
            <SettingTextArea rows={2} />
          </SettingRow>
          <SettingNote>
            <p>
              State in your privacy notice that payments are made through Stripe. You can change the notice on{" "}
              <Link to="/admin/terms" className="k-lnk">
                Terms and privacy
              </Link>
              .
            </p>
          </SettingNote>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}
