import { data, Form, useNavigation } from "react-router";
import { Tag } from "~/components/kanati";
import { RoutePopup, RoutePopupClose } from "~/components/route-popup";
import { menuPermission } from "~/config/admin-menu";
import { loadSettings } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { type AppServices, servicesContext } from "~/server/services";
import { PROOF_DAYS, recordName, recordValue, SSO_PAGE } from "../config";
import { checkDomain, dohTxt, domainsOf, ensureDomains, type Lookup } from "../domains.server";
import { CopyLine, when } from "../parts";
import type { Route } from "./+types/domain";

/**
 * Prove a domain (decision 44): the DNS TXT record that shows the organisation controls a connection's email
 * domain, and Check now. Until every domain is proved, the connection can't be switched on. It opens over
 * Organisation sign-in in the shared pop-up, at its own address (app/routes.ts).
 */

// Organisation sign-in stays behind it and keeps the top bar: this page names no title of its own.
export const handle: FrameHandle = { guides: ["ADM-INT-HT-05"] };

export function meta() {
  return [{ title: "Prove a domain | Administration" }];
}

async function find(services: AppServices, params: { connectionId?: string; domain?: string }) {
  const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
  const c = connections.find((x) => x.id === params.connectionId);
  const domain = String(params.domain ?? "").toLowerCase();
  if (c?.scope !== "domains" || !c.domains.includes(domain)) throw data("Page not found", { status: 404 });
  await ensureDomains(services.db, [c]);
  const row = (await domainsOf(services.db, c.id)).find((d) => d.domain === domain);
  if (!row) throw data("Page not found", { status: 404 });
  return { c, row };
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, menuPermission("/admin/integrations/sso"));
  const { c, row } = await find(services, params);
  return {
    connection: { id: c.id, name: c.name },
    domain: row.domain,
    record: { name: recordName(row.domain), value: recordValue(row.token) },
    proved: row.provedAt?.toISOString() ?? null,
    checked: row.checkedAt?.toISOString() ?? null,
    result: (row.lastResult ?? null) as Lookup | null,
    lost: row.lostAt?.toISOString() ?? null,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  await requireStaff(services, request, menuPermission("/admin/integrations/sso"));
  const { row } = await find(services, params);
  const r = await checkDomain(services.db, row, dohTxt);
  return { result: r.result };
}

/** What a check found, as sentences saying what it means and what to do. */
const resultWords = (result: Lookup, domain: string): string =>
  ({
    found: `The record proving ${domain} was found.`,
    missing: `This site looked for the record on ${domain} but didn't find it. If it has just been added, it can take from a few minutes to a day to show.`,
    wrong: `A record was found on ${domain}, but its value isn't the one shown below. Check the value was copied in full, with nothing added.`,
    unreachable: `This site couldn't look up ${domain}'s records just now. Nothing is wrong with what you entered. It tries again every hour for ${PROOF_DAYS} days, or press Check now later.`,
  })[result];

export default function ProveDomain({ loaderData, actionData }: Route.ComponentProps) {
  const { connection, domain, record, proved, checked, result, lost } = loaderData;
  const busy = useNavigation().state !== "idle";
  const just = actionData?.result;
  return (
    <RoutePopup title={`Prove you own ${domain}`} back={SSO_PAGE}>
      <div className="space-y-3" data-sso-domain="">
        <p className="k-cs">
          For the connection {connection.name}. Until {domain} is proved, the connection can't be switched on.
          This stops anyone setting up a connection for a domain they don't control and signing in as its
          people.
        </p>
        {just && (
          <p
            role="status"
            className={`k-note ${just === "found" ? "k-note-ok" : "k-note-warn"}`}
            data-sso-checked=""
          >
            {just === "found"
              ? `${domain} is proved. You can now switch ${connection.name} on: choose it on Organisation sign-in.`
              : `Checked just now. ${resultWords(just, domain)}`}
          </p>
        )}
        {lost && !proved && (
          <p role="alert" className="k-note k-note-bad">
            The record proving {domain} went on {when(lost)}, so {connection.name} was switched off. Add the
            record again, check it, then switch the connection back on.
          </p>
        )}
        <p>{proved ? <Tag tone="ok">Domain proved</Tag> : <Tag tone="warn">Not proved yet</Tag>}</p>
        <section aria-labelledby="rec-h" className="space-y-3">
          <h3 id="rec-h" className="font-semibold">
            Add this TXT record to the domain
          </h3>
          <p className="k-cs">
            Whoever looks after {domain}'s website or email adds it in the domain's DNS settings (where the
            domain's records are kept, usually with the company the domain was bought from).
          </p>
          <CopyLine id="rname" label="Name" value={record.name} what="the record's name" />
          <CopyLine id="rval" label="Value" value={record.value} what="the record's value" />
          <p className="k-hint">
            Leave the record in place afterwards. The site checks it from time to time, and stops the
            connection if it goes.
          </p>
        </section>
        <dl
          className="grid gap-x-4 gap-y-2 text-sm [&_dd]:min-w-0 [&_dd]:wrap-anywhere"
          style={{ gridTemplateColumns: "minmax(6rem,max-content) minmax(0,1fr)" }}
        >
          <dt className="text-(--tx2)">Last checked</dt>
          <dd data-sso-last-checked="">
            {checked
              ? `${when(checked).replace(/^./, (c) => c.toUpperCase())}. ${result ? resultWords(result, domain) : ""}`
              : "It hasn't been checked yet."}
          </dd>
          <dt className="text-(--tx2)">Checked again</dt>
          <dd>
            {proved
              ? "Once a day, to make sure the record is still there."
              : `Every hour for ${PROOF_DAYS} days after the domain was added. You can also press Check now at any time. A new record can take from a few minutes to a day to show.`}
          </dd>
        </dl>
      </div>
      <Form method="post" className="k-dlg-f" preventScrollReset>
        <RoutePopupClose>Close</RoutePopupClose>
        <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
          {busy ? "Checking…" : "Check now"}
        </button>
      </Form>
    </RoutePopup>
  );
}
