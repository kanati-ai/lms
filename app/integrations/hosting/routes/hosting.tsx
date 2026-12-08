import { useEffect, useRef } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { PhoneHead, Tag } from "~/components/kanati";
import { AskFirst } from "~/components/popup";
import { menuPermission } from "~/config/admin-menu";
import { requireIntegrations } from "~/integrations/guard.server";
import { ForYourItTeam } from "~/integrations/page-parts";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { checkCloudflare, UNREACHABLE } from "../cloudflare";
import {
  ACCOUNT_ID,
  type CloudflareKeys,
  HOSTING_NAME,
  HOSTING_PATH,
  PENDING_MINUTES,
  type PlanetScaleKeys,
  PROVIDER_NAMES,
  PROVIDERS,
  type Provider,
  PS_NAME,
} from "../config";
import { hostingFetch, readNow } from "../daily.server";
import { checkPlanetScale, PS_UNREACHABLE } from "../planetscale";
import { publishedOnWords } from "../prices";
import {
  dropPending,
  holdPending,
  keyHints,
  pendingHints,
  pendingTokens,
  readKeys,
  removeKeys,
  saveKeys,
} from "../secrets.server";
import type { Route } from "./+types/hosting";

/**
 * Settings, Integrations, Hosting costs (decision 62): the read-only keys to the organisation's own Cloudflare and
 * PlanetScale accounts. Check keys tries what is typed (or, with nothing typed, what is saved) and says in words
 * what each key lacks; Save checks it the same way, refuses a key that can't read anything or can change things,
 * keeps it encrypted and reads the account straight away, so the dashboard's panel fills in. A token is never sent
 * back to the page: it shows only its last four characters. A token that passes Check keys is kept as pending
 * (secrets.server.ts), so Save keeps it with its box left empty.
 */

const SUB = "Settings";
/** The how-to for making the two read-only keys on the providers' own sites. */
const KEYS_GUIDE = "ADM-INT-HT-07";

export const handle: FrameHandle = {
  title: HOSTING_NAME,
  guides: ["ADM-INT-HT-07", "ADM-INT-EX-04"],
  frame: { title: "heading", sub: () => SUB, trail: () => integrationsTrail() },
};

export function meta() {
  return [{ title: `${HOSTING_NAME} | Integrations | Administration` }];
}

const PERMISSION = () => menuPermission(HOSTING_PATH);

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor } = await requireStaff(services, request, PERMISSION());
  return {
    hints: await keyHints(services.db, services.secret),
    pending: await pendingHints(services.db, actor.id),
    published: publishedOnWords(),
  };
}

type Check = { state: "working" | "partly" | "refused"; lines: string[] };
type Values = Record<string, string>;
type Result =
  | { stage: "checked"; checks: Partial<Record<Provider, Check>>; values: Values }
  | { stage: "saved"; message: string; checks: Partial<Record<Provider, Check>> }
  | {
      stage: "errors";
      errors: Record<string, string>;
      checks: Partial<Record<Provider, Check>>;
      values: Values;
    }
  | { stage: "done"; message: string };

/** The fields that are not secret, sent back to refill the form; the tokens never are. */
const PLAIN = ["accountId", "organisation", "database", "branch", "tokenId"] as const;

const field = (form: FormData, k: string) => String(form.get(k) ?? "").trim();

/**
 * What was typed for each provider, completed from what is waiting and what is saved: a provider with nothing typed
 * is left alone, and a token left empty is the one that passed Check keys, or else the saved one.
 */
function entered(
  form: FormData,
  saved: Awaited<ReturnType<typeof readKeys>>,
  pending: Record<Provider, string | null>,
) {
  const errors: Record<string, string> = {};
  const cfTyped = field(form, "accountId") || field(form, "cfToken");
  const psTyped = ["organisation", "database", "tokenId", "psToken"].some((k) => field(form, k));
  let cloudflare: CloudflareKeys | null = null;
  let planetscale: PlanetScaleKeys | null = null;
  if (cfTyped) {
    const accountId = (field(form, "accountId") || saved.cloudflare?.accountId || "").toLowerCase();
    const token = field(form, "cfToken") || pending.cloudflare || saved.cloudflare?.token || "";
    if (!ACCOUNT_ID.test(accountId))
      errors.accountId =
        "A Cloudflare account ID is 32 letters and numbers. Copy it from the address of your Cloudflare dashboard, or from Account details on its home page.";
    if (!token) errors.cfToken = "Paste the API token you made for this site.";
    else if (/\s/.test(token) || token.length < 20)
      errors.cfToken =
        "That doesn't look like a Cloudflare API token. Copy it again: Cloudflare shows it only once.";
    if (!errors.accountId && !errors.cfToken) cloudflare = { accountId, token };
  }
  if (psTyped) {
    const organisation = field(form, "organisation") || saved.planetscale?.organisation || "";
    const database = field(form, "database") || saved.planetscale?.database || "";
    const branch = field(form, "branch") || "main";
    const token = field(form, "psToken") || pending.planetscale || saved.planetscale?.token || "";
    // A new token goes with the ID typed beside it; the saved token keeps its saved ID unless another is typed.
    const tokenId =
      field(form, "psToken") || pending.planetscale
        ? field(form, "tokenId")
        : field(form, "tokenId") || saved.planetscale?.tokenId || "";
    const name = (v: string, k: string, what: string) => {
      if (!PS_NAME.test(v))
        errors[k] = `Enter the ${what} as PlanetScale shows it, in lower-case letters, numbers and dashes.`;
    };
    name(organisation, "organisation", "organisation's name");
    name(database, "database", "database's name");
    name(branch, "branch", "branch's name");
    if (!token) errors.psToken = "Paste the service token you made for this site.";
    else if (/\s/.test(token))
      errors.psToken = "That doesn't look like a service token. Copy it again from PlanetScale.";
    if (Object.keys(errors).every((k) => !["organisation", "database", "branch", "psToken"].includes(k)))
      planetscale = { organisation, database, branch, tokenId, token };
  }
  return { cloudflare, planetscale, errors, typed: Boolean(cfTyped || psTyped) };
}

async function check(
  which: { cloudflare: CloudflareKeys | null; planetscale: PlanetScaleKeys | null },
  now: Date,
) {
  const fetch = hostingFetch();
  const checks: Partial<Record<Provider, Check>> = {};
  if (which.cloudflare) checks.cloudflare = await checkCloudflare(which.cloudflare, { fetch, now });
  if (which.planetscale) checks.planetscale = await checkPlanetScale(which.planetscale, { fetch });
  return checks;
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor } = await requireStaff(services, request, PERMISSION());
  const form = await request.formData();
  const intent = field(form, "intent");
  const db = services.db;
  const now = new Date();
  if (intent === "remove-cloudflare" || intent === "remove-planetscale") {
    const provider: Provider = intent === "remove-cloudflare" ? "cloudflare" : "planetscale";
    const gone = await removeKeys(db, actor, provider);
    return data<Result>({
      stage: "done",
      message: gone
        ? `The keys to ${PROVIDER_NAMES[provider]} are removed. Its figures are no longer read or shown on the dashboard.`
        : "There were no keys to remove.",
    });
  }
  const saved = await readKeys(db, services.secret);
  // A token typed now replaces whatever was waiting for that provider.
  const typedToken: Record<Provider, string> = {
    cloudflare: field(form, "cfToken"),
    planetscale: field(form, "psToken"),
  };
  for (const p of PROVIDERS) if (typedToken[p]) await dropPending(db, p);
  const typed = entered(form, saved, await pendingTokens(db, services.secret, actor.id, now));
  const values: Values = Object.fromEntries(PLAIN.map((k) => [k, field(form, k)]));
  if (Object.keys(typed.errors).length)
    return data<Result>({ stage: "errors", errors: typed.errors, checks: {}, values }, { status: 400 });
  if (intent === "check") {
    // With nothing typed, the saved keys are checked.
    const which = typed.typed ? typed : saved;
    if (!which.cloudflare && !which.planetscale)
      return data<Result>({
        stage: "errors",
        errors: { form: "There are no keys to check yet. Enter them below first." },
        checks: {},
        values,
      });
    const checks = await check(which, now);
    // A token typed and accepted waits, encrypted, for Save, so it needn't be pasted again.
    for (const p of PROVIDERS) {
      const keys = which[p];
      if (typedToken[p] && keys && checks[p] && checks[p].state !== "refused")
        await holdPending(db, services.secret, actor.id, p, keys.token, now);
    }
    return data<Result>({ stage: "checked", checks, values });
  }
  if (!typed.cloudflare && !typed.planetscale)
    return data<Result>({
      stage: "errors",
      errors: { form: "Nothing was entered, so nothing was saved." },
      checks: {},
      values,
    });
  // Each key is checked before it is kept: one that can't read anything, or can change things, is refused. One
  // that couldn't be checked because the provider didn't answer is kept, and read again tomorrow.
  const checks = await check(typed, now);
  const unreachable = (c: Check | undefined) => c?.lines[0] === UNREACHABLE || c?.lines[0] === PS_UNREACHABLE;
  const refused = (Object.keys(checks) as Provider[]).filter(
    (p) => checks[p]?.state === "refused" && !unreachable(checks[p]),
  );
  for (const p of refused) await dropPending(db, p);
  if (refused.length)
    return data<Result>(
      {
        stage: "errors",
        errors: {
          form: `Nothing was saved: ${refused.map((p) => PROVIDER_NAMES[p]).join(" and ")} refused the key, as said below.`,
        },
        checks,
        values,
      },
      { status: 400 },
    );
  const said: string[] = [];
  for (const p of ["cloudflare", "planetscale"] as const) {
    const keys = typed[p];
    if (!keys) continue;
    await saveKeys(db, services.secret, actor, p, keys);
    await dropPending(db, p);
    const read = await readNow(db, services.secret, p, now);
    said.push(
      read?.ok
        ? `The keys to ${PROVIDER_NAMES[p]} are saved, and its figures are on the dashboard.`
        : `The keys to ${PROVIDER_NAMES[p]} are saved. Its figures couldn't be read just now; the site tries again tomorrow morning.`,
    );
  }
  return data<Result>({ stage: "saved", message: said.join(" "), checks });
}

function CheckLines({ check }: { check: Check }) {
  const tone =
    check.state === "working" ? "k-note-ok" : check.state === "partly" ? "k-note-warn" : "k-note-bad";
  return (
    <div role="status" className={`k-note ${tone}`} data-key-check={check.state}>
      <ul className="space-y-1">
        {check.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

export default function HostingPage({ loaderData, actionData }: Route.ComponentProps) {
  const { hints, pending, published } = loaderData;
  /** What a token box says while empty: the token that passed Check keys, or else the saved one. */
  const tokenPlaceholder = (p: Provider) =>
    pending[p]
      ? `Checked, ending ${pending[p]}: press Save to keep it`
      : hints[p]
        ? `Saved, ending ${hints[p].hint}`
        : undefined;
  const tokenHint = `Leave empty to keep the token you checked (for ${PENDING_MINUTES} minutes) or the saved one.`;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  // A token typed is never kept in the page once the site has answered: the boxes are emptied, and after a save the
  // whole form starts afresh.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!result) return;
    if (result.stage === "saved") form.current?.reset();
    for (const name of ["cfToken", "psToken"]) {
      const box = form.current?.elements.namedItem(name);
      if (box instanceof HTMLInputElement) box.value = "";
    }
  }, [result]);
  const values = result && "values" in result ? result.values : {};
  const errors = result?.stage === "errors" ? result.errors : {};
  const checks = result && "checks" in result ? result.checks : {};
  const err = (k: string) =>
    errors[k] ? (
      <p id={`${k}-error`} className="k-err">
        {errors[k]}
      </p>
    ) : null;
  const described = (k: string, hint?: string) =>
    [errors[k] ? `${k}-error` : "", hint ?? ""].filter(Boolean).join(" ") || undefined;
  const input = (
    k: string,
    label: string,
    opts: { hint?: string; secret?: boolean; placeholder?: string; value?: string } = {},
  ) => (
    <div className="space-y-1">
      <label htmlFor={k} className="k-label">
        {label}
      </label>
      <input
        id={k}
        name={k}
        type={opts.secret ? "password" : "text"}
        autoComplete={opts.secret ? "new-password" : "off"}
        spellCheck={false}
        className="k-field"
        defaultValue={opts.secret ? "" : (values[k] ?? opts.value ?? "")}
        placeholder={opts.placeholder}
        aria-describedby={described(k, opts.hint ? `${k}-help` : undefined)}
        aria-invalid={errors[k] ? true : undefined}
      />
      {opts.hint && (
        <p id={`${k}-help`} className="k-hint">
          {opts.hint}
        </p>
      )}
      {err(k)}
    </div>
  );
  const savedLine = (p: Provider) => {
    const h = hints[p];
    return h ? (
      <p className="k-cs" data-saved-key={p}>
        <Tag tone="ok">Saved</Tag> {h.where ? `${h.where}. ` : ""}Token ending {h.hint}, entered on{" "}
        {longDay(h.at)}.
      </p>
    ) : (
      <p className="k-cs" data-saved-key={p}>
        <Tag>Not set up</Tag> No keys saved yet.
      </p>
    );
  };
  return (
    <div className="k-page st-page space-y-3" data-hosting-page="">
      <PhoneHead title={HOSTING_NAME} sub={SUB} />
      <p className="st-lead">
        See on the dashboard which plans this site runs on, how much of what they include is used this month,
        and what it is costing. Once a day the site reads your own Cloudflare and PlanetScale accounts with
        read-only keys: they can read figures and nothing else. Nothing is sent anywhere.
      </p>
      <p>
        <Link to={`/guides/${KEYS_GUIDE}`} className="k-lnk" data-keys-guide="">
          How to make the keys
        </Link>
      </p>
      {result?.stage === "saved" || result?.stage === "done" ? (
        <p role="status" className="k-note k-note-ok" data-hosting-said="">
          {result.message}{" "}
          {result.stage === "saved" && <Link to="/admin?item=panel%3Ahosting">Open the dashboard</Link>}
        </p>
      ) : null}
      {errors.form && (
        <p role="alert" className="k-note k-note-bad" data-hosting-said="">
          {errors.form}
        </p>
      )}
      <Form method="post" id="hosting-keys" ref={form} className="space-y-3" noValidate>
        <fieldset className="rounded-xl border border-(--tedge) bg-(--tile)" aria-describedby="cf-about">
          <legend className="k-ct float-left w-full px-[18px] pt-[15px] pb-2">Cloudflare</legend>
          <div className="k-cb clear-left space-y-3">
            <p id="cf-about" className="k-cs">
              Runs the site, its files and its email.
            </p>
            {savedLine("cloudflare")}
            {input("accountId", "Account ID", {
              hint: "32 letters and numbers, in the address of your Cloudflare dashboard.",
              placeholder: hints.cloudflare?.where || undefined,
            })}
            {input("cfToken", "Read-only API token", {
              secret: true,
              hint: `Needs Account Analytics: Read, and Billing: Read for Cloudflare's own charges. ${tokenHint}`,
              placeholder: tokenPlaceholder("cloudflare"),
            })}
            {checks.cloudflare && <CheckLines check={checks.cloudflare} />}
          </div>
        </fieldset>
        <fieldset className="rounded-xl border border-(--tedge) bg-(--tile)" aria-describedby="ps-about">
          <legend className="k-ct float-left w-full px-[18px] pt-[15px] pb-2">PlanetScale</legend>
          <div className="k-cb clear-left space-y-3">
            <p id="ps-about" className="k-cs">
              Holds the site's database.
            </p>
            {savedLine("planetscale")}
            {input("organisation", "Organisation", {
              hint: "Its name as it shows in PlanetScale's addresses.",
            })}
            {input("database", "Database")}
            {input("branch", "Branch", { hint: "Usually main.", value: "main" })}
            {input("tokenId", "Service token ID", {
              hint: "Shown on the token's page in PlanetScale, beside ID.",
            })}
            {input("psToken", "Service token", {
              secret: true,
              hint: `Needs read_invoices for the organisation and read_branch for the database. ${tokenHint}`,
              placeholder: tokenPlaceholder("planetscale"),
            })}
            {checks.planetscale && <CheckLines check={checks.planetscale} />}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-3">
          <button type="submit" name="intent" value="check" className="k-btn k-btn-alt" disabled={busy}>
            Check keys
          </button>
          <button type="submit" name="intent" value="save" className="k-btn k-btn-pri" disabled={busy}>
            Save
          </button>
        </div>
      </Form>

      {(hints.cloudflare || hints.planetscale) && (
        <section aria-labelledby="remove-h" className="rounded-xl border border-(--tedge) bg-(--tile)">
          <div className="k-ch">
            <h2 id="remove-h" className="k-ct">
              Stop reading an account
            </h2>
          </div>
          <div className="k-cb space-y-2">
            <p className="k-cs">
              Removes the keys from this site. Figures already read stay until they are cleared out, two years
              on.
            </p>
            <div className="flex flex-wrap gap-3">
              {(["cloudflare", "planetscale"] as const)
                .filter((p) => hints[p])
                .map((p) => (
                  <AskFirst
                    key={p}
                    label={`Remove the keys to ${PROVIDER_NAMES[p]}`}
                    openerClassName="k-btn k-btn-alt st-risky"
                    title={`Remove the keys to ${PROVIDER_NAMES[p]}?`}
                    says="Its figures stop being read. To read them again, the keys must be entered again."
                    confirm="Remove the keys"
                    fields={{ intent: `remove-${p}` }}
                    disabled={busy}
                  />
                ))}
            </div>
          </div>
        </section>
      )}

      <section aria-labelledby="how-h" className="rounded-xl border border-(--tedge) bg-(--tile)">
        <div className="k-ch">
          <h2 id="how-h" className="k-ct">
            What it can and can't know
          </h2>
        </div>
        <div className="k-cb">
          <ul className="list-disc space-y-1 pl-5">
            <li>Cloudflare gives this month's use and its own charges so far, read once a day.</li>
            <li>
              PlanetScale gives its use, and charges only once a month's invoice is issued, so this month is
              its plan's price plus any use beyond what it includes, worked out here for this database.
            </li>
            <li>
              PlanetScale's invoices are the bill for the whole organisation, all its databases, so they are
              shown apart from this database's estimate and never added to it.
            </li>
            <li>The forecast is this month's pace carried to its end. It is an estimate, and says so.</li>
            <li>
              Past months: PlanetScale's invoices are all there from the start. Cloudflare's own figures go
              back three months, so the Year view fills in as this site keeps each day's figures.
            </li>
            <li>
              Included amounts and prices are as the providers published them on {published}. Every amount is
              in US dollars, as both providers bill.
            </li>
          </ul>
        </div>
      </section>

      <ForYourItTeam>
        <p>
          Cloudflare: an API token with Account Analytics: Read and Billing: Read. The site asks the GraphQL
          Analytics API (workersInvocationsAdaptive, r2StorageAdaptiveGroups, r2OperationsAdaptiveGroups,
          emailSendingAdaptiveGroups), the account's subscriptions and its billable usage.
        </p>
        <p>
          PlanetScale: a service token with read_invoices for the organisation and read_branch for the site's
          database, sent with the token's ID as authorization "ID:token" (a token with no ID is sent as a
          bearer token). The site asks for the branch, its metrics, and the organisation's invoices and their
          lines. An invoice covers every database in the organisation, so it is shown apart from this
          database's own estimate and never added to it.
        </p>
        <p>
          Keys are encrypted under their own purpose (v2/hosting), never shown again and never logged. The
          accounts are read once a day, at the first hourly run after 06:00 UK time, and when keys are saved.
        </p>
      </ForYourItTeam>
    </div>
  );
}
