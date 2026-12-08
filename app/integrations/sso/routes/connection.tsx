import { eq } from "drizzle-orm";
import { type ReactNode, useEffect, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { HelpHint } from "~/components/help-hint";
import { CardHead, KIcon, PhoneHead, Tag } from "~/components/kanati";
import { menuPermission } from "~/config/admin-menu";
import { loadSettings } from "~/config/store.server";
import { settingChanges } from "~/db/schema";
import { requireIntegrations } from "~/integrations/guard.server";
// The package's own help hints (docs/hints/organisation-sign-in.yaml), built into its pages only.
import "~/integrations/hints";
import { SetUpSteps } from "~/integrations/page-parts";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import { previewConnections, saveConnections, typesForNewPeople } from "../admin.server";
import { certificateEnds, certificateInfo } from "../certificate";
import {
  ADD_STEPS,
  CHOICES,
  type ConnectionKind,
  connectionSchema,
  entityIdFor,
  freeSlug,
  GOOGLE_ISSUER,
  guidedIssuer,
  isGuided,
  type LoginService,
  metadataPath,
  microsoftIssuer,
  oktaDomainProblem,
  oktaIssuer,
  returnPath,
  SERVICES,
  SSO_PAGE,
  type SsoConnection,
  samlReturnPath,
  serviceKeys,
  startPath,
  tenantProblem,
} from "../config";
import { CopyLine, PreviewCard, type PreviewData, when } from "../parts";
import { fetchIdpMetadata, readIdpMetadata } from "../saml.server";
import { dropPending, secretHint } from "../secrets.server";
import { connectionStates } from "../state.server";
import type { Route } from "./+types/connection";

/**
 * Add a connection, or change one (decision 44): the site's details to give the login service, the login service's
 * details, who the connection covers and lets in, its checks, and a test. Saved through Preview the change, with
 * change history and undo; the client secret is held encrypted while the preview is checked, then recorded as
 * entered. A SAML connection has no client secret: its login service's details come from its metadata (an address
 * the site reads, or the XML pasted) or are entered by hand.
 */

/** How a SAML connection's login service details are given. */
type From = "url" | "xml" | "manual";
const FROM: From[] = ["url", "xml", "manual"];

/** A certificate shown to an administrator: its thumbprint's end and its last day. */
const certificateLines = (certificates: readonly string[]) =>
  certificates.flatMap((c) => {
    const info = certificateInfo(c);
    return info
      ? [{ thumbprint: info.thumbprint, ends: certificateEnds(info), gone: info.notAfter < new Date() }]
      : [];
  });

/** Certificates as PEM, for the box they were entered in. */
const asPem = (certificates: readonly string[]) =>
  certificates
    .map(
      (c) =>
        `-----BEGIN CERTIFICATE-----\n${c.match(/.{1,64}/g)?.join("\n") ?? ""}\n-----END CERTIFICATE-----`,
    )
    .join("\n");

const isNew = (params: { connectionId?: string }) => !params.connectionId || params.connectionId === "new";

/** What the page is called (decision 47): choosing, connecting a chosen service, or changing a connection. */
type Naming = { existing: boolean; choose: boolean; service: LoginService | null };
const CONNECT: Record<LoginService, string> = {
  microsoft: "Connect Microsoft 365",
  google: "Connect Google Workspace",
  okta: "Connect Okta",
  portal: "Connect a membership portal",
  other: "Connect another login service",
};
const ADD = "Add an organisation sign-in";
const CHANGE = "Change an organisation sign-in";
const titleOf = (d: Naming | undefined) =>
  !d ? ADD : d.existing ? CHANGE : d.choose || !d.service ? ADD : CONNECT[d.service];
const SUB = "Integrations · Sign-in";

export const handle: FrameHandle<Naming & { connection: SsoConnection | null }> = {
  title: "Organisation sign-in",
  guides: ["ADM-INT-HT-04", "ADM-INT-RF-02"],
  frame: {
    title: "heading",
    name: (d) => titleOf(d),
    sub: () => SUB,
    trail: (d) =>
      d?.existing
        ? integrationsTrail([{ label: "Organisation sign-in", to: SSO_PAGE }], d.connection?.name ?? CHANGE)
        : d && !d.choose && d.service
          ? integrationsTrail(
              [
                { label: "Organisation sign-in", to: SSO_PAGE },
                { label: "Add", to: `${SSO_PAGE}/new` },
              ],
              SERVICES[d.service].name,
            )
          : integrationsTrail([{ label: "Organisation sign-in", to: SSO_PAGE }], "Add"),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${titleOf(loaderData)} | Administration` }];
}

const PERMISSION = () => menuPermission("/admin/integrations/sso");

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, PERMISSION());
  const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
  const found = isNew(params) ? null : connections.find((c) => c.id === params.connectionId);
  if (!isNew(params) && !found) throw data("Page not found", { status: 404 });
  const url = new URL(request.url);
  const saved = url.searchParams.get("saved");
  let savedChange: string | null = null;
  if (saved && /^[0-9a-f-]{36}$/.test(saved)) {
    const [row] = await services.db
      .select({ id: settingChanges.id })
      .from(settingChanges)
      .where(eq(settingChanges.id, saved))
      .limit(1);
    savedChange = row?.id ?? null;
  }
  const state = found ? (await connectionStates(services.db, [found.id])).get(found.id) : null;
  const kindAsked = url.searchParams.get("kind") === "saml" ? "saml" : "oidc";
  // Adding starts by choosing the login service (decision 47); the choice is in the address, so Back works.
  const asked = url.searchParams.get("service");
  const service = (serviceKeys as string[]).includes(asked ?? "") ? (asked as LoginService) : null;
  return {
    choose: !found && !service,
    service: found ? found.service : service,
    added: url.searchParams.has("added"),
    existing: Boolean(found),
    kind: (found?.kind ?? kindAsked) as ConnectionKind,
    connection: found ?? null,
    id: found?.id ?? crypto.randomUUID(),
    taken: connections.filter((c) => c.id !== found?.id).map((c) => c.slug),
    base: services.baseURL.replace(/\/$/, ""),
    secret: found ? await secretHint(services.db, found.id) : null,
    types: await typesForNewPeople(services),
    test: state?.lastTestAt
      ? {
          at: state.lastTestAt.toISOString(),
          ok: Boolean(state.lastTestOk),
          words: state.lastTestWords ?? "",
        }
      : null,
    tested: url.searchParams.has("tested"),
    saved: url.searchParams.has("saved") ? { changeId: savedChange } : null,
  };
}

/** Certificates as pasted: one or more, PEM or base64. */
function pastedCertificates(text: string): string[] {
  const blocks = text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  const list = blocks ?? (text.trim() ? [text] : []);
  return list.map((b) =>
    b
      .replace(/-----(BEGIN|END) CERTIFICATE-----/g, "")
      .replace(/\s+/g, "")
      .trim(),
  );
}

/** What a guided form (Microsoft 365, Google Workspace, Okta) asks for beyond the connection's own fields. */
type Guided = { tenant: string; oktaDomain: string };
const guidedFrom = (form: FormData): Guided => ({
  tenant: String(form.get("tenant") ?? ""),
  oktaDomain: String(form.get("oktaDomain") ?? ""),
});

/** The connection as typed, over the one being changed. */
function typed(form: FormData, id: string, was: SsoConnection | null, taken: readonly string[]) {
  const name = String(form.get("name") ?? "").trim();
  const scope = form.get("scope") === "any" ? "any" : "domains";
  // A guided form is always OpenID Connect; its issuer is worked out by the action (guidedIssuer).
  const guided = !was && form.get("guided") === "yes";
  const kind: ConnectionKind = was?.kind ?? (!guided && form.get("kind") === "saml" ? "saml" : "oidc");
  const domains = String(form.get("domains") ?? "")
    // Separated by commas (or semicolons or new lines), as the box asks, so an entry with a space in it is kept whole
    // and quoted whole if it isn't a domain.
    .split(/[,;\n]+/)
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  const saml = kind === "saml";
  return {
    id,
    slug: was?.slug ?? freeSlug(name, taken),
    name,
    kind,
    service: (serviceKeys as string[]).includes(String(form.get("service")))
      ? (String(form.get("service")) as LoginService)
      : "other",
    issuer: String(form.get(saml ? "entityId" : "issuer") ?? "").trim(),
    clientId: saml ? "" : String(form.get("clientId") ?? "").trim(),
    samlSignInUrl: saml ? String(form.get("samlSignInUrl") ?? "").trim() : "",
    samlCertificates: saml ? pastedCertificates(String(form.get("samlCertificate") ?? "")) : [],
    samlMetadataUrl:
      saml && form.get("from") === "url" ? String(form.get("samlMetadataUrl") ?? "").trim() : "",
    samlEmailAttribute: saml ? String(form.get("samlEmailAttribute") ?? "").trim() : "",
    scope,
    domains: scope === "domains" ? domains : [],
    newPeople: form.get("who") === "new",
    newType: String(form.get("newType") ?? "learner"),
    trustTwoStep: form.get("trustTwoStep") === "yes",
    allowLink: scope === "domains" && form.get("allowLink") === "yes",
    trustEmails: scope === "any" && form.get("trustEmails") === "yes",
    anyConfirmedAt: was?.anyConfirmedAt ?? "",
    on: was?.on ?? false,
  } satisfies SsoConnection;
}

type Result =
  | { stage: "preview"; preview: PreviewData; values: SsoConnection; from?: From; guided?: Guided }
  | {
      stage: "errors";
      errors: Record<string, string>;
      values?: SsoConnection;
      from?: From;
      guided?: Guided;
    }
  | { stage: "done"; ok: boolean; message: string };

/**
 * A SAML connection's login service details from its metadata, read from its address or from the XML pasted, over
 * what was typed by hand. The address is kept, so previewing a change again reads it again (a new certificate,
 * say); pasted XML is read once into the fields.
 */
async function withMetadata(
  values: SsoConnection,
  form: FormData,
  baseURL: string,
): Promise<{ ok: true; values: SsoConnection; from: From } | { ok: false; errors: Record<string, string> }> {
  const from = FROM.includes(form.get("from") as From) ? (form.get("from") as From) : "manual";
  if (values.kind !== "saml" || from === "manual") return { ok: true, values, from: "manual" };
  let xml: string;
  if (from === "url") {
    if (!values.samlMetadataUrl)
      return { ok: false, errors: { samlMetadataUrl: "Enter the login service's metadata address." } };
    const got = await fetchIdpMetadata(values.samlMetadataUrl, baseURL);
    if (!got.ok) return { ok: false, errors: { samlMetadataUrl: got.problem } };
    xml = got.xml;
  } else {
    xml = String(form.get("samlMetadataXml") ?? "").trim();
    if (!xml) return { ok: false, errors: { samlMetadataXml: "Paste the login service's metadata." } };
  }
  const read = readIdpMetadata(xml);
  if (!read.ok)
    return { ok: false, errors: { [from === "url" ? "samlMetadataUrl" : "samlMetadataXml"]: read.problem } };
  return {
    ok: true,
    from: from === "url" ? "url" : "manual",
    values: {
      ...values,
      issuer: read.details.entityId,
      samlSignInUrl: read.details.signInUrl,
      samlCertificates: read.details.certificates,
    },
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor, access } = await requireStaff(services, request, PERMISSION());
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
  const was = isNew(params) ? null : (connections.find((c) => c.id === params.connectionId) ?? null);
  if (!isNew(params) && !was) throw data("Page not found", { status: 404 });
  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    if (r.ok && isNew(params)) throw redirect("/admin/integrations/sso");
    return data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  if (intent === "cancel") {
    if (actor.id) await dropPending(services.db, actor.id);
    return data<Result>({ stage: "done", ok: true, message: "Nothing was changed." });
  }
  if (intent === "apply") {
    // How people sign in, and whether the site trusts another service's second check, changes only with fresh proof
    // of who is doing it (ASVS 4.0.3 V4.3.3).
    await requireFreshProof(services, request, new URL(request.url).pathname);
    const r = await saveConnections(services, actor, form);
    if (!r.ok) return data<Result>({ stage: "errors", errors: r.errors }, { status: r.stale ? 409 : 400 });
    const id = String(form.get("connectionId") ?? "");
    // A connection just added goes to Organisation sign-in with it chosen: its switch, Prove the domain and Test the
    // connection are in the panel beside the list, and Back from there no longer leads to the add form, which could
    // add a second copy of it. A change to one already there comes back to its own page.
    if (isNew(params)) throw redirect(`${SSO_PAGE}?sel=${id}&added=${r.changeId ?? ""}`);
    throw redirect(`${SSO_PAGE}/${id}?saved=${r.changeId ?? ""}`);
  }
  const id = was?.id ?? String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id) || connections.some((c) => c.id === id && !was))
    return data<Result>({ stage: "errors", errors: { _: "Open Add a connection again." } }, { status: 400 });
  const typedOnes = typed(
    form,
    id,
    was,
    connections.filter((c) => c.id !== id).map((c) => c.slug),
  );
  // A guided form's issuer: typed under Advanced, or worked out from the directory ID or Okta domain.
  const guided = !was && form.get("guided") === "yes" ? guidedFrom(form) : undefined;
  let asTyped = typedOnes;
  let guidedProblem: Record<string, string> = {};
  if (guided) {
    const worked = guidedIssuer(typedOnes.service, {
      issuer: String(form.get("issuer") ?? ""),
      ...guided,
    });
    if ("problem" in worked) guidedProblem = { [worked.field]: worked.problem };
    else asTyped = { ...typedOnes, issuer: worked.issuer };
  }
  const read = await withMetadata(asTyped, form, services.baseURL);
  const from: From = read.ok
    ? read.from
    : FROM.includes(form.get("from") as From)
      ? (form.get("from") as From)
      : "url";
  if (!read.ok)
    return data<Result>({ stage: "errors", errors: read.errors, values: asTyped, from }, { status: 400 });
  const values = read.values;
  const one = connectionSchema.safeParse(values);
  if (!one.success) {
    const errors: Record<string, string> = {};
    for (const i of one.error.issues) errors[String(i.path[0] ?? "_")] ??= i.message;
    // An issuer that couldn't be worked out is the directory ID's or Okta domain's problem, not the issuer's.
    if (Object.keys(guidedProblem).length) delete errors.issuer;
    return data<Result>(
      { stage: "errors", errors: { ...errors, ...guidedProblem }, values, from, guided },
      { status: 400 },
    );
  }
  const secret = values.kind === "oidc" ? String(form.get("clientSecret") ?? "").trim() : "";
  if (!was && !secret && values.kind === "oidc")
    return data<Result>(
      {
        stage: "errors",
        errors: { clientSecret: "Enter the client secret from the login service." },
        values,
        guided,
      },
      { status: 400 },
    );
  if (secret.length > 1000)
    return data<Result>(
      {
        stage: "errors",
        errors: { clientSecret: "That is too long for a client secret." },
        values,
        guided,
      },
      { status: 400 },
    );
  const after = was ? connections.map((c) => (c.id === id ? one.data : c)) : [...connections, one.data];
  const p = await previewConnections(services, actor, after, {
    connectionId: id,
    ...(secret ? { secret } : {}),
  });
  if (!p.ok)
    return data<Result>({ stage: "errors", errors: p.errors, values, from, guided }, { status: 400 });
  return data<Result>({ stage: "preview", preview: p.preview, values: one.data, from, guided });
}

/** The guided form's fields on its Connect step; the rest are on Who it covers. */
const CONNECT_FIELDS = ["name", "tenant", "oktaDomain", "issuer", "clientId", "clientSecret"];

/** Which of the guided form's steps to show after an answer: the one with the first problem, or Who it covers. */
function stepFor(r: Result | undefined): 1 | 2 {
  if (r?.stage === "errors" && Object.keys(r.errors).some((k) => CONNECT_FIELDS.includes(k))) return 1;
  return r?.stage === "errors" || r?.stage === "preview" ? 2 : 1;
}

/** Step 1 of adding: which login the organisation's people use (decision 47). */
function ChooseService() {
  const icon = (s: LoginService) => (s === "portal" ? "people" : s === "other" ? "window" : "lock");
  return (
    <div className="k-page st-page st-page-wide space-y-3" data-sso-choose="">
      <PhoneHead title={ADD} sub={SUB} />
      <SetUpSteps names={ADD_STEPS} current={0} />
      <section className="rounded-xl border border-(--tedge) bg-(--tile)" aria-labelledby="q-h">
        <CardHead
          id="q-h"
          title="Which login do your people use?"
          sub="Choose one and the next step shows exactly what to do there, with what this site can fill in already filled in."
          hint={<HelpHint id="sso.choose" />}
        />
        <div className="k-cb">
          <ul className="k-pick">
            {CHOICES.map((c) => (
              <li key={c.service}>
                <Link className="k-opt" to={`${SSO_PAGE}/new?service=${c.service}`}>
                  <span className="k-ixi" aria-hidden="true">
                    <KIcon name={icon(c.service)} size={24} />
                  </span>
                  <span className="min-w-0">
                    <span className="k-ixn block">{SERVICES[c.service].name}</span>
                    <span className="k-ixs block">{c.line}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

/** Where each guided service's own set-up happens, and what to do there, around the redirect address. */
function InService({ service, redirect }: { service: LoginService; redirect: ReactNode }) {
  if (service === "google")
    return (
      <section
        className="rounded-xl border border-(--tedge) bg-(--tile)"
        aria-labelledby="how-h"
        data-sso-how="google"
      >
        <CardHead
          id="how-h"
          title="In Google"
          sub="Someone who manages your Google Workspace does this once, in the Google Cloud console."
        />
        <div className="k-cb">
          <ol className="k-numl">
            <li>
              <div>
                Make an OAuth client ID for a <strong>Web application</strong>, named after this site.
              </div>
            </li>
            <li>
              <div className="space-y-2">
                <p>Add this as an authorised redirect URI:</p>
                {redirect}
              </div>
            </li>
            <li>
              <div>
                Copy the <strong>Client ID</strong> and <strong>Client secret</strong> it shows into the boxes
                here.
              </div>
            </li>
          </ol>
        </div>
      </section>
    );
  if (service === "okta")
    return (
      <section
        className="rounded-xl border border-(--tedge) bg-(--tile)"
        aria-labelledby="how-h"
        data-sso-how="okta"
      >
        <CardHead
          id="how-h"
          title="In Okta"
          sub="Someone who manages your Okta organisation does this once, in its Admin Console."
        />
        <div className="k-cb">
          <ol className="k-numl">
            <li>
              <div>
                Under <strong>Applications</strong>, create an app integration that signs in with{" "}
                <strong>OIDC - OpenID Connect</strong>, as a <strong>Web Application</strong> named after this
                site.
              </div>
            </li>
            <li>
              <div className="space-y-2">
                <p>Add this as its sign-in redirect URI:</p>
                {redirect}
              </div>
            </li>
            <li>
              <div>
                Copy its <strong>Client ID</strong> and <strong>Client secret</strong>, and your Okta domain,
                into the boxes here.
              </div>
            </li>
          </ol>
        </div>
      </section>
    );
  return (
    <section
      className="rounded-xl border border-(--tedge) bg-(--tile)"
      aria-labelledby="how-h"
      data-sso-how="microsoft"
    >
      <CardHead
        id="how-h"
        title="In Microsoft"
        sub="Someone who manages your Microsoft 365 does this once. It takes about five minutes."
      />
      <div className="k-cb">
        <ol className="k-numl">
          <li>
            <div>
              Open the Microsoft Entra admin centre, then <strong>App registrations</strong>, then{" "}
              <strong>New registration</strong>.
            </div>
          </li>
          <li>
            <div className="space-y-2">
              <p>
                Name it after this site, choose <strong>Web</strong>, and paste this as the redirect address:
              </p>
              {redirect}
            </div>
          </li>
          <li>
            <div>
              Under <strong>Certificates &amp; secrets</strong>, make a new client secret and copy its{" "}
              <strong>Value</strong>.
            </div>
          </li>
          <li>
            <div>
              Copy the two IDs from the app's <strong>Overview</strong> page into the boxes here.
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}

/**
 * The page is drawn afresh for each login service chosen. Choosing another from the list changes only the address
 * (?service=google), so the same page stayed on screen with what it held for the first choice: its boxes, its kind
 * and its service, and showed Microsoft's boxes under "Connect Google Workspace" until a reload.
 */
export default function ConnectionRoute(props: Route.ComponentProps) {
  const { loaderData } = props;
  // A new connection's id is made afresh at each load, so it isn't part of the key: only an existing one's is.
  const which = loaderData.existing ? loaderData.id : "new";
  return <ConnectionPage key={`${which}:${loaderData.service ?? ""}:${loaderData.kind}`} {...props} />;
}

function ConnectionPage({ loaderData, actionData }: Route.ComponentProps) {
  const { existing, connection, id, taken, base, secret, types, test, tested, saved } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const values: SsoConnection | null =
    (result?.stage === "errors" || result?.stage === "preview" ? result.values : null) ?? connection;
  const errors = result?.stage === "errors" ? result.errors : {};
  const chosen = loaderData.service;
  const guided = !existing && chosen !== null && isGuided(chosen);
  const typedGuided = result?.stage === "errors" || result?.stage === "preview" ? result.guided : undefined;
  const [name, setName] = useState(values?.name ?? "");
  // A membership portal's people use their own addresses, so its connection starts not tied to email domains.
  const [scope, setScope] = useState(values?.scope ?? (chosen === "portal" ? "any" : "domains"));
  const [service, setService] = useState<LoginService>(values?.service ?? chosen ?? "microsoft");
  const [kind, setKind] = useState<ConnectionKind>(values?.kind ?? loaderData.kind);
  // The client secret typed is kept in this page while details are corrected: the server never sends it back, and
  // the form is drawn afresh after each answer, so without this its box would empty after a refusal and the person
  // would have to go back for it. It is only ever in this browser and in what is sent, as when it was typed.
  const [clientSecret, setClientSecret] = useState("");
  // Once saved, the secret is in place: its box empties, so a later save keeps it rather than entering it again.
  useEffect(() => {
    if (saved) setClientSecret("");
  }, [saved]);
  // The guided form: its two steps on one form, shown one at a time once the page's scripts run.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [step, setStep] = useState(stepFor(result));
  useEffect(() => setStep(stepFor(result)), [result]);
  const [tenant, setTenant] = useState(typedGuided?.tenant ?? "");
  const [oktaDomain, setOktaDomain] = useState(typedGuided?.oktaDomain ?? "");
  const [issuer, setIssuer] = useState<string | null>(
    result?.stage === "errors" || result?.stage === "preview" ? (result.values?.issuer ?? null) : null,
  );
  const firstFrom: From =
    (result?.stage === "errors" || result?.stage === "preview" ? result.from : undefined) ??
    (connection ? (connection.samlMetadataUrl ? "url" : "manual") : "url");
  const [from, setFrom] = useState<From>(firstFrom);
  // Pasted metadata is read into the fields, which are then shown to check.
  useEffect(() => {
    if (result?.stage === "errors" || result?.stage === "preview") if (result.from) setFrom(result.from);
  }, [result]);
  const saml = kind === "saml";
  const slug = connection?.slug ?? (name.trim() ? freeSlug(name, taken) : "");
  const certificates = values?.kind === "saml" ? certificateLines(values.samlCertificates) : [];
  const err = (k: string) =>
    errors[k] ? (
      <p id={`${k}-error`} className="k-err">
        {errors[k]}
      </p>
    ) : null;
  const describedBy = (k: string, hint: string) => (errors[k] ? `${k}-error ${hint}` : hint);
  const invalid = (k: string) => (errors[k] ? true : undefined);
  const title = titleOf(loaderData);
  const firstScope = values?.scope ?? (chosen === "portal" ? "any" : "domains");
  const fieldErrors = Object.entries(errors).filter(([k]) =>
    [
      "name",
      "tenant",
      "oktaDomain",
      "issuer",
      "clientId",
      "clientSecret",
      "domains",
      "newType",
      "samlSignInUrl",
      "samlCertificates",
      "samlMetadataUrl",
      "samlMetadataXml",
      "samlEmailAttribute",
    ].includes(k),
  );
  // Who the connection covers and its checks: the same on the whole form and as the guided form's third step.
  const whoCard = (
    <fieldset className="relative rounded-xl border border-(--tedge) bg-(--tile)">
      <legend className="k-ct float-left w-full px-[18px] pt-[15px] pr-12 pb-2">Who it covers</legend>
      <span className="absolute top-3 right-3">
        <HelpHint id="sso.who" />
      </span>
      <div className="k-cb clear-left space-y-3">
        <fieldset className="space-y-1">
          <legend className="k-label pb-1">The connection covers</legend>
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="radio"
              className="k-check mt-0.5"
              name="scope"
              value="domains"
              defaultChecked={firstScope === "domains"}
              onChange={() => setScope("domains")}
            />
            <span>
              <strong className="font-semibold">People with email addresses in these domains</strong>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="radio"
              className="k-check mt-0.5"
              name="scope"
              value="any"
              defaultChecked={firstScope === "any"}
              onChange={() => setScope("any")}
              aria-describedby="scope-any-help"
            />
            <span>
              <strong className="font-semibold">Not tied to email domains</strong>
            </span>
          </label>
          <p id="scope-any-help" className="k-hint">
            For a login service whose people use their own addresses, such as a membership portal. People
            press "Sign in with" its name on the sign-in page, and the login service is trusted for any
            address it gives, so switching it on asks for your confirmation.
          </p>
        </fieldset>
        {scope === "domains" ? (
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <label htmlFor="domains" className="k-label">
                Email domains
              </label>
              <HelpHint id="sso.domains" />
            </div>
            <input
              id="domains"
              name="domains"
              type="text"
              className="k-field"
              defaultValue={values?.domains.join(", ") ?? ""}
              aria-invalid={invalid("domains")}
              aria-describedby={describedBy("domains", "domains-help")}
            />
            <p id="domains-help" className="k-hint">
              The part after the @. Separate several with commas. Each one must be proved before the
              connection can be switched on.
            </p>
            {err("domains")}
          </div>
        ) : (
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="checkbox"
              className="k-check mt-0.5"
              name="trustEmails"
              value="yes"
              defaultChecked={values?.trustEmails ?? false}
              aria-describedby="trust-emails-help"
            />
            <span>
              The login service checks every email address
              <span id="trust-emails-help" className="k-hint block">
                {saml
                  ? "SAML doesn't say whether the login service checked an address, so a SAML connection not tied to email domains can be switched on only with this ticked. Tick it only if the login service checks every address before people can sign in with it."
                  : "Off: only addresses the login service marks as checked (email_verified) are accepted. Switch it on only if it checks every address before people can sign in with it."}
              </span>
            </span>
          </label>
        )}
        <fieldset className="relative space-y-1">
          <legend className="k-label pr-10 pb-1">Who can sign in this way</legend>
          <span className="absolute -top-1 right-0">
            <HelpHint id="sso.who-signs-in" />
          </span>
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="radio"
              className="k-check mt-0.5"
              name="who"
              value="existing"
              defaultChecked={!values?.newPeople}
            />
            <span>
              <strong className="font-semibold">Only people who already have an account here</strong>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="radio"
              className="k-check mt-0.5"
              name="who"
              value="new"
              defaultChecked={values?.newPeople ?? false}
              aria-describedby="who-help"
            />
            <span>
              <strong className="font-semibold">Also new people, who get an account as</strong>
            </span>
          </label>
          <div className="pl-8">
            <select
              id="who-type"
              name="newType"
              className="k-select w-auto min-w-40 flex-none"
              aria-label="User type for new people"
              defaultValue={values?.newType ?? "learner"}
              aria-invalid={invalid("newType")}
              aria-describedby={errors.newType ? "newType-error" : undefined}
            >
              {types.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
            {err("newType")}
          </div>
          <p id="who-help" className="k-hint">
            Anyone the login service lets in
            {scope === "domains" ? ", with an email address in these domains," : ""} gets an account the first
            time they sign in.
          </p>
        </fieldset>
      </div>
    </fieldset>
  );
  const checksCard = (
    <fieldset className="relative rounded-xl border border-(--tedge) bg-(--tile)">
      <legend className="k-ct float-left w-full px-[18px] pt-[15px] pr-12 pb-2">Checks</legend>
      <span className="absolute top-3 right-3">
        <HelpHint id="sso.checks" />
      </span>
      <div className="k-cb clear-left space-y-3">
        <div>
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="checkbox"
              className="k-check mt-0.5"
              name="trustTwoStep"
              value="yes"
              defaultChecked={values?.trustTwoStep ?? false}
              aria-describedby="two-help"
            />
            <span>Trust the organisation's own two-step check for administrators</span>
          </label>
          <p id="two-help" className="k-hint pl-8">
            Off: administrators still enter this site's authenticator code after signing in. Switch it on only
            if the login service always asks for a second step.
          </p>
        </div>
        {scope === "domains" && (
          <div>
            <label className="flex min-h-11 items-start gap-3">
              <input
                type="checkbox"
                className="k-check mt-0.5"
                name="allowLink"
                value="yes"
                defaultChecked={values?.allowLink ?? false}
                aria-describedby="link-help"
              />
              <span>People in these domains can still ask for an emailed link</span>
            </label>
            <p id="link-help" className="k-hint pl-8">
              Off: they can only sign in through the login service, so leaving the organisation ends their
              access here too.
            </p>
          </div>
        )}
      </div>
    </fieldset>
  );
  if (loaderData.choose) return <ChooseService />;
  // The guided form's redirect address, once there is a name to make it from.
  const redirectLine = slug ? (
    <CopyLine
      id="ret"
      label="Redirect address"
      value={`${base}${returnPath(slug)}`}
      what="the redirect address"
    />
  ) : (
    <p className="k-hint" data-sso-return-later="">
      The redirect address appears here once you enter what people see.
    </p>
  );
  const shownIssuer =
    issuer ??
    (service === "microsoft"
      ? !tenantProblem(tenant)
        ? microsoftIssuer(tenant)
        : ""
      : service === "okta"
        ? !oktaDomainProblem(oktaDomain)
          ? oktaIssuer(oktaDomain)
          : ""
        : GOOGLE_ISSUER);
  const stepNow = existing ? 3 : guided && ready ? step : 1;
  return (
    <div className="k-page st-page st-page-wide space-y-3" data-sso-connection-page="">
      <PhoneHead title={title} sub={SUB} />
      {(!existing || loaderData.added) && <SetUpSteps names={ADD_STEPS} current={stepNow} />}
      {saved && (
        <div className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3">
          <p role="status">
            {saved.changeId ? "Saved. It is listed in the change history, where it can be undone." : "Saved."}
            {connection?.scope === "domains" && !connection.on
              ? " To switch it on, choose it on Organisation sign-in: prove each email domain there first."
              : ""}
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
      {tested && test && (
        <p role="status" className={`k-note ${test.ok ? "k-note-ok" : "k-note-bad"}`} data-sso-tested="">
          {test.ok ? "Test worked. " : "Test didn't work. "}
          {test.words}
        </p>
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
          {fieldErrors.length
            ? `Some details need changing before the change can be previewed. ${fieldErrors.map(([, m]) => m).join(" ")}`
            : Object.values(errors).join(" ")}
        </p>
      )}
      {result?.stage === "preview" && <PreviewCard preview={result.preview} />}
      {guided ? (
        <Form
          method="post"
          className="space-y-3"
          noValidate
          autoComplete="off"
          key={JSON.stringify(values) + (result?.stage ?? "")}
          data-sso-guided={service}
        >
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="guided" value="yes" />
          <input type="hidden" name="service" value={service} />
          <input type="hidden" name="kind" value="oidc" />
          {/* Step 2, Connect. Before the page's scripts run, both steps show, one under the other. */}
          <div className="space-y-3" hidden={ready && step !== 1} data-sso-step="connect">
            <div className="grid items-start gap-3 2xl:grid-cols-2">
              <div className="min-w-0 space-y-3">
                <InService service={service} redirect={redirectLine} />
              </div>
              <div className="min-w-0 space-y-3">
                <fieldset className="rounded-xl border border-(--tedge) bg-(--tile)">
                  <legend className="k-ct float-left w-full px-[18px] pt-[15px] pb-2">Here</legend>
                  <div className="k-cb clear-left space-y-3">
                    <div className="space-y-1">
                      <label htmlFor="name" className="k-label">
                        What people see
                      </label>
                      <input
                        id="name"
                        name="name"
                        type="text"
                        className="k-field"
                        defaultValue={values?.name ?? ""}
                        onInput={(e) => setName(e.currentTarget.value)}
                        aria-invalid={invalid("name")}
                        aria-describedby={describedBy("name", "name-help")}
                      />
                      <p id="name-help" className="k-hint">
                        The organisation's name on the sign-in page, as in Sign in with …
                      </p>
                      {err("name")}
                    </div>
                    {service === "microsoft" && (
                      <div className="space-y-1">
                        <label htmlFor="tenant" className="k-label">
                          Directory (tenant) ID
                        </label>
                        <input
                          id="tenant"
                          name="tenant"
                          type="text"
                          className="k-field font-mono"
                          placeholder="00000000-0000-0000-0000-000000000000"
                          defaultValue={tenant}
                          onInput={(e) => setTenant(e.currentTarget.value)}
                          aria-invalid={invalid("tenant")}
                          aria-describedby={describedBy("tenant", "tenant-help")}
                        />
                        <p id="tenant-help" className="k-hint">
                          From the app's Overview page.
                        </p>
                        {err("tenant")}
                      </div>
                    )}
                    {service === "okta" && (
                      <div className="space-y-1">
                        <label htmlFor="oktaDomain" className="k-label">
                          Okta domain
                        </label>
                        <input
                          id="oktaDomain"
                          name="oktaDomain"
                          type="text"
                          className="k-field font-mono"
                          placeholder="your-company.okta.com"
                          defaultValue={oktaDomain}
                          onInput={(e) => setOktaDomain(e.currentTarget.value)}
                          aria-invalid={invalid("oktaDomain")}
                          aria-describedby={describedBy("oktaDomain", "oktaDomain-help")}
                        />
                        <p id="oktaDomain-help" className="k-hint">
                          The address you sign in to Okta at, without https://.
                        </p>
                        {err("oktaDomain")}
                      </div>
                    )}
                    <div className="space-y-1">
                      <label htmlFor="clientId" className="k-label">
                        {service === "microsoft" ? "Application (client) ID" : "Client ID"}
                      </label>
                      <input
                        id="clientId"
                        name="clientId"
                        type="text"
                        className="k-field font-mono"
                        placeholder={
                          service === "microsoft" ? "00000000-0000-0000-0000-000000000000" : undefined
                        }
                        defaultValue={values?.clientId ?? ""}
                        autoComplete="off"
                        aria-invalid={invalid("clientId")}
                        aria-describedby={describedBy("clientId", "clientId-help")}
                      />
                      <p id="clientId-help" className="k-hint">
                        {service === "microsoft" ? "Also from the Overview page." : "From the app you made."}
                      </p>
                      {err("clientId")}
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="clientSecret" className="k-label">
                        {service === "microsoft" ? "Client secret value" : "Client secret"}
                      </label>
                      <input
                        id="clientSecret"
                        name="clientSecret"
                        type="password"
                        className="k-field font-mono"
                        autoComplete="new-password"
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                        aria-invalid={invalid("clientSecret")}
                        aria-describedby={describedBy("clientSecret", "clientSecret-help")}
                      />
                      <p id="clientSecret-help" className="k-hint">
                        Kept encrypted and never shown again.
                      </p>
                      {err("clientSecret")}
                    </div>
                    <details className="k-advanced" open={Boolean(errors.issuer)}>
                      <summary>Advanced</summary>
                      <div className="space-y-3 pb-2">
                        <div className="space-y-1">
                          <label htmlFor="issuer" className="k-label">
                            Issuer address
                          </label>
                          <input
                            id="issuer"
                            name="issuer"
                            type="url"
                            className="k-field font-mono"
                            placeholder={SERVICES[service].example}
                            value={shownIssuer}
                            onChange={(e) => setIssuer(e.currentTarget.value)}
                            aria-invalid={invalid("issuer")}
                            aria-describedby={describedBy("issuer", "issuer-help")}
                          />
                          <p id="issuer-help" className="k-hint">
                            {service === "microsoft"
                              ? "Filled in from the directory ID."
                              : service === "okta"
                                ? "Filled in from the Okta domain."
                                : "The same for every Google Workspace organisation."}{" "}
                            Change it only if your IT team asks you to.
                          </p>
                          {err("issuer")}
                        </div>
                        <p className="k-hint">
                          Uses OpenID Connect. To use SAML instead,{" "}
                          <Link className="k-lnk" to={`${SSO_PAGE}/new?service=other&kind=saml`}>
                            choose Another login service
                          </Link>
                          .
                        </p>
                      </div>
                    </details>
                  </div>
                </fieldset>
                {ready && (
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className="k-btn k-btn-pri" onClick={() => setStep(2)}>
                      Next: who it covers
                    </button>
                    <Link className="k-btn k-btn-alt" to={`${SSO_PAGE}/new`}>
                      Back
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
          {/* Step 3, Who it covers: the same cards and checks as the whole form. */}
          <div className="space-y-3" hidden={ready && step !== 2} data-sso-step="who">
            <div className="grid items-start gap-3 2xl:grid-cols-2">
              <div className="min-w-0 space-y-3">{whoCard}</div>
              <div className="min-w-0 space-y-3">{checksCard}</div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" value="preview" className="k-btn k-btn-pri" name="intent" disabled={busy}>
                Preview the change
              </button>
              {ready && (
                <button type="button" className="k-btn k-btn-alt" onClick={() => setStep(1)}>
                  Back
                </button>
              )}
              <span className="k-cs">
                Shown to you before saving; recorded in the change history, with undo. The connection starts
                off: once it is saved, test it and switch it on. The client secret is recorded as entered,
                never shown, and can't be undone.
              </span>
            </div>
          </div>
        </Form>
      ) : (
        <Form
          method="post"
          className="space-y-3"
          noValidate
          autoComplete="off"
          key={JSON.stringify(values) + (result?.stage ?? "")}
        >
          <input type="hidden" name="id" value={id} />
          <div className="grid items-start gap-3 2xl:grid-cols-2">
            <div className="min-w-0 space-y-3">
              <fieldset className="rounded-xl border border-(--tedge) bg-(--tile)" data-sso-kind="">
                <legend className="k-ct float-left w-full px-[18px] pt-[15px] pb-2">
                  Kind of connection
                </legend>
                <div className="k-cb clear-left space-y-2">
                  <p className="k-cs">
                    Use the one the login service offers. If it offers both, choose OpenID Connect.
                  </p>
                  {existing ? (
                    <>
                      <input type="hidden" name="kind" value={kind} />
                      <p>
                        <strong className="font-semibold">
                          {kind === "saml" ? "SAML" : "OpenID Connect"}
                        </strong>
                      </p>
                      <p className="k-hint">
                        Fixed once saved, because the login service has been given this kind's addresses.
                      </p>
                    </>
                  ) : (
                    <div className="flex flex-wrap gap-x-6">
                      {(["oidc", "saml"] as const).map((k) => (
                        <label key={k} className="flex min-h-11 items-center gap-3">
                          <input
                            type="radio"
                            className="k-check"
                            name="kind"
                            value={k}
                            checked={kind === k}
                            onChange={() => setKind(k)}
                          />
                          <span>
                            <strong className="font-semibold">
                              {k === "saml" ? "SAML" : "OpenID Connect"}
                            </strong>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  <p className="k-hint">
                    OpenID Connect is the usual way for Microsoft and Google work accounts. SAML is an older
                    way that many organisations' login services still offer.
                  </p>
                </div>
              </fieldset>
              <section aria-labelledby="give-h" className="rounded-xl border border-(--tedge) bg-(--tile)">
                <div className="k-ch">
                  <div className="min-w-0">
                    <h2 id="give-h" className="k-ct">
                      1. Give the login service this site's details
                    </h2>
                  </div>
                </div>
                <div className="k-cb space-y-3">
                  {saml ? (
                    <p className="k-cs">
                      In the login service (for Microsoft, the Entra admin centre), add this site as an app
                      that signs in with SAML, and give it these details.
                    </p>
                  ) : (
                    <p className="k-cs">
                      In the login service (for Microsoft, the Entra admin centre), register this site as an
                      app and give it this address. It is where people come back to after signing in.
                    </p>
                  )}
                  {!slug ? (
                    <p className="k-hint" data-sso-return-later="">
                      {saml ? "This site's details appear" : "The sign-in return address appears"} here once
                      you enter a name below.
                    </p>
                  ) : saml ? (
                    <div className="space-y-3" data-sso-saml-site="">
                      <CopyLine
                        id="entity"
                        label="Entity ID"
                        value={entityIdFor(base, slug)}
                        what="the entity ID"
                      />
                      <p className="k-hint">The name this site goes by at the login service.</p>
                      <CopyLine
                        id="acs"
                        label="SAML return address (assertion consumer service)"
                        value={`${base}${samlReturnPath(slug)}`}
                        what="the SAML return address"
                      />
                      <p className="k-hint">Where the login service sends people back to, signed in.</p>
                      <CopyLine
                        id="meta"
                        label="Metadata address"
                        value={`${base}${metadataPath(slug)}`}
                        what="the metadata address"
                      />
                      <p className="k-hint">
                        Both of the above in one file, for a login service that reads or uploads an app's
                        details.
                        {existing && connection ? (
                          <>
                            {" "}
                            <a
                              className="k-lnk"
                              href={metadataPath(connection.slug)}
                              download={`${connection.slug}-metadata.xml`}
                            >
                              Download it
                            </a>
                            .
                          </>
                        ) : (
                          " It can be read once the connection is saved."
                        )}
                      </p>
                    </div>
                  ) : (
                    <CopyLine
                      id="ret"
                      label="Sign-in return address"
                      value={`${base}${returnPath(slug)}`}
                      what="the sign-in return address"
                    />
                  )}
                  {existing && connection && (
                    <>
                      <CopyLine
                        id="start"
                        label="Start address"
                        value={`${base}${startPath(connection.slug)}`}
                        what="the start address"
                      />
                      <p className="k-hint">
                        Link to this from your portal: people already signed in there go straight in.
                      </p>
                    </>
                  )}
                </div>
              </section>
              <fieldset className="rounded-xl border border-(--tedge) bg-(--tile)">
                <legend className="k-ct float-left w-full px-[18px] pt-[15px] pb-2">
                  2. Enter the login service's details
                </legend>
                <div className="k-cb clear-left space-y-3">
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
                      onInput={(e) => setName(e.currentTarget.value)}
                      aria-invalid={invalid("name")}
                      aria-describedby={describedBy("name", "name-help")}
                    />
                    <p id="name-help" className="k-hint">
                      Shown to you here, and to people as the organisation's name on the sign-in page.
                    </p>
                    {err("name")}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="service" className="k-label">
                      Login service
                    </label>
                    <select
                      id="service"
                      name="service"
                      className="k-select w-auto min-w-40 flex-none"
                      defaultValue={values?.service ?? chosen ?? "microsoft"}
                      onChange={(e) => setService(e.currentTarget.value as LoginService)}
                    >
                      {serviceKeys.map((k) => (
                        <option key={k} value={k}>
                          {SERVICES[k].name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {saml ? (
                    <>
                      <fieldset className="space-y-1">
                        <legend className="k-label pb-1">Its details</legend>
                        {(
                          [
                            ["url", "Read them from its metadata address"],
                            ["xml", "Paste its metadata"],
                            ["manual", "Enter them by hand"],
                          ] as const
                        ).map(([k, label]) => (
                          <label key={k} className="flex min-h-11 items-start gap-3">
                            <input
                              type="radio"
                              className="k-check mt-0.5"
                              name="from"
                              value={k}
                              checked={from === k}
                              onChange={() => setFrom(k)}
                            />
                            <span>
                              <strong className="font-semibold">{label}</strong>
                            </span>
                          </label>
                        ))}
                      </fieldset>
                      {from === "url" && (
                        <div className="space-y-1">
                          <label htmlFor="samlMetadataUrl" className="k-label">
                            Metadata address
                          </label>
                          <input
                            id="samlMetadataUrl"
                            name="samlMetadataUrl"
                            type="url"
                            className="k-field font-mono"
                            defaultValue={values?.samlMetadataUrl ?? ""}
                            aria-invalid={invalid("samlMetadataUrl")}
                            aria-describedby={describedBy("samlMetadataUrl", "samlMetadataUrl-help")}
                          />
                          <p id="samlMetadataUrl-help" className="k-hint">
                            The address of the login service's details for this app (for Microsoft, the App
                            Federation Metadata Url). The site reads it each time you preview a change, so a
                            new certificate is picked up then.
                          </p>
                          {err("samlMetadataUrl")}
                        </div>
                      )}
                      {from === "xml" && (
                        <div className="space-y-1">
                          <label htmlFor="samlMetadataXml" className="k-label">
                            Metadata (XML)
                          </label>
                          <textarea
                            id="samlMetadataXml"
                            name="samlMetadataXml"
                            rows={6}
                            className="k-field font-mono text-xs"
                            spellCheck={false}
                            aria-invalid={invalid("samlMetadataXml")}
                            aria-describedby={describedBy("samlMetadataXml", "samlMetadataXml-help")}
                          />
                          <p id="samlMetadataXml-help" className="k-hint">
                            The login service's metadata file for this app, opened and pasted whole. Its
                            details are read into the fields below.
                          </p>
                          {err("samlMetadataXml")}
                        </div>
                      )}
                      {from === "manual" ? (
                        <>
                          <div className="space-y-1">
                            <label htmlFor="entityId" className="k-label">
                              Its entity ID
                            </label>
                            <input
                              id="entityId"
                              name="entityId"
                              type="text"
                              className="k-field font-mono"
                              defaultValue={values?.kind === "saml" ? values.issuer : ""}
                              aria-invalid={invalid("issuer")}
                              aria-describedby={describedBy("issuer", "entityId-help")}
                            />
                            <p id="entityId-help" className="k-hint">
                              The name the login service goes by (for Microsoft, the Microsoft Entra
                              Identifier).
                            </p>
                            {err("issuer")}
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="samlSignInUrl" className="k-label">
                              Its sign-in address
                            </label>
                            <input
                              id="samlSignInUrl"
                              name="samlSignInUrl"
                              type="url"
                              className="k-field font-mono"
                              defaultValue={values?.samlSignInUrl ?? ""}
                              aria-invalid={invalid("samlSignInUrl")}
                              aria-describedby={describedBy("samlSignInUrl", "samlSignInUrl-help")}
                            />
                            <p id="samlSignInUrl-help" className="k-hint">
                              Where the site sends people to sign in (for Microsoft, the Login URL).
                            </p>
                            {err("samlSignInUrl")}
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="samlCertificate" className="k-label">
                              Its signing certificate
                            </label>
                            <textarea
                              id="samlCertificate"
                              name="samlCertificate"
                              rows={5}
                              className="k-field font-mono text-xs"
                              spellCheck={false}
                              defaultValue={values?.kind === "saml" ? asPem(values.samlCertificates) : ""}
                              aria-invalid={invalid("samlCertificates")}
                              aria-describedby={describedBy("samlCertificates", "samlCertificate-help")}
                            />
                            <p id="samlCertificate-help" className="k-hint">
                              The certificate the login service signs its answers with, as text, starting
                              -----BEGIN CERTIFICATE----- (for Microsoft, Certificate (Base64), opened as
                              text). Answers it doesn't sign are refused.
                            </p>
                            {err("samlCertificates")}
                          </div>
                        </>
                      ) : (
                        <>
                          {err("issuer")}
                          {err("samlSignInUrl")}
                          {err("samlCertificates")}
                        </>
                      )}
                      {certificates.length > 0 && (
                        <div className="space-y-1" data-sso-certificates="">
                          <p className="k-label">Signing certificates</p>
                          <ul className="k-cs space-y-0.5">
                            {certificates.map((c) => (
                              <li key={c.thumbprint}>
                                Thumbprint <span className="font-mono">{c.thumbprint}</span>,{" "}
                                {c.gone ? `ran out on ${c.ends}` : `until ${c.ends}`}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="space-y-1">
                        <label htmlFor="samlEmailAttribute" className="k-label">
                          Attribute holding the email address (optional)
                        </label>
                        <input
                          id="samlEmailAttribute"
                          name="samlEmailAttribute"
                          type="text"
                          className="k-field font-mono"
                          defaultValue={values?.samlEmailAttribute ?? ""}
                          aria-invalid={invalid("samlEmailAttribute")}
                          aria-describedby={describedBy("samlEmailAttribute", "samlEmailAttribute-help")}
                        />
                        <p id="samlEmailAttribute-help" className="k-hint">
                          Leave empty to use the usual ones (email, mail, or Microsoft's emailaddress claim),
                          then the name ID when it is an email address.
                        </p>
                        {err("samlEmailAttribute")}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="space-y-1">
                        <label htmlFor="issuer" className="k-label">
                          Its address (issuer)
                        </label>
                        <input
                          id="issuer"
                          name="issuer"
                          type="url"
                          placeholder={SERVICES[service].example}
                          className="k-field font-mono"
                          defaultValue={values?.issuer ?? ""}
                          aria-invalid={invalid("issuer")}
                          aria-describedby={describedBy("issuer", "issuer-help")}
                        />
                        <p id="issuer-help" className="k-hint">
                          The login service shows this when you register the app.
                        </p>
                        {err("issuer")}
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="clientId" className="k-label">
                          Client ID
                        </label>
                        <input
                          id="clientId"
                          name="clientId"
                          type="text"
                          className="k-field font-mono"
                          defaultValue={values?.clientId ?? ""}
                          autoComplete="off"
                          aria-invalid={invalid("clientId")}
                          aria-describedby={describedBy("clientId", "clientId-help")}
                        />
                        <p id="clientId-help" className="k-hint">
                          Also from the registered app.
                        </p>
                        {err("clientId")}
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="clientSecret" className="k-label">
                          Client secret
                        </label>
                        <input
                          id="clientSecret"
                          name="clientSecret"
                          type="password"
                          className="k-field font-mono"
                          autoComplete="new-password"
                          placeholder={secret ? `Saved, ending ${secret.hint}` : ""}
                          value={clientSecret}
                          onChange={(e) => setClientSecret(e.target.value)}
                          aria-invalid={invalid("clientSecret")}
                          aria-describedby={describedBy("clientSecret", "clientSecret-help")}
                        />
                        <p id="clientSecret-help" className="k-hint">
                          Kept encrypted and never shown again.
                          {existing ? " Leave empty to keep the one you have." : ""}
                        </p>
                        {err("clientSecret")}
                      </div>
                    </>
                  )}
                </div>
              </fieldset>
            </div>
            <div className="min-w-0 space-y-3">
              {whoCard}
              {checksCard}
              <section aria-labelledby="test-h" className="rounded-xl border border-(--tedge) bg-(--tile)">
                <div className="k-ch">
                  <div className="min-w-0">
                    <h2 id="test-h" className="k-ct">
                      Test it
                    </h2>
                  </div>
                  {test ? (
                    <Tag tone={test.ok ? "ok" : "bad"}>
                      {test.ok ? `Worked ${when(test.at)}` : `Didn't work ${when(test.at)}`}
                    </Tag>
                  ) : (
                    <Tag>Not tested yet</Tag>
                  )}
                </div>
                <div className="k-cb space-y-2">
                  <p className="k-cs">
                    Signs you in through the connection once, with your own work account, to check it works.
                    Nothing changes for anyone else.
                  </p>
                  {test?.words && <p className="k-cs">{test.words}</p>}
                </div>
                <div className="k-cf k-cf-start">
                  {existing && (secret || connection?.kind === "saml") ? (
                    <Link
                      className="k-btn k-btn-alt"
                      to={`/admin/integrations/sso/${id}/test`}
                      reloadDocument
                    >
                      Test the connection
                    </Link>
                  ) : (
                    <p className="k-hint">
                      {saml
                        ? "Save the connection first, then test it here."
                        : "Save the connection first, with its client secret, then test it here."}
                    </p>
                  )}
                </div>
              </section>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" value="preview" className="k-btn k-btn-pri" name="intent" disabled={busy}>
              Preview the change
            </button>
            <span className="k-cs">
              Shown to you before saving; recorded in the change history, with undo.
              {existing ? "" : " The connection starts off."}
              {saml ? "" : " The client secret is recorded as entered, never shown, and can't be undone."}
            </span>
          </div>
        </Form>
      )}
    </div>
  );
}
