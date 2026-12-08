import { applyChange, loadSettings } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { Integration, IntegrationAttention } from "~/integrations/registry.server";
import type { Database } from "~/server/db";
import {
  checkDomain,
  dohTxt,
  dueForCheck,
  lostDomains,
  removeUnusedDomains,
  type TxtResolver,
} from "./domains.server";
import { removeUnused } from "./secrets.server";
import { erasePeople, peopleRows, refusedConnections, removeUnusedState } from "./state.server";

/**
 * Single sign-on as an integration (decision 44): its entry in the registry, and the registry's points it uses.
 * Everything else about it is in this folder.
 */

export const SSO_TAB = "/admin/integrations/sso";

const time = (d: Date) =>
  d.toLocaleString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });

/**
 * The hourly job: checks domains still waiting to be proved (for seven days) and proved ones once a day. A proved
 * domain whose record has gone on two checks in a row switches its connection off, through the configuration model,
 * recorded in the audit log. Secrets, domains and state of connections no longer in the settings are removed.
 */
export async function hourlyDomains(
  db: Database,
  siteName: string,
  now = new Date(),
  resolve: TxtResolver = dohTxt,
) {
  const lost = new Set<string>();
  for (const row of await dueForCheck(db, now)) {
    const r = await checkDomain(db, row, resolve, now);
    if (r.lost) {
      lost.add(row.connectionId);
      await db.insert(auditEvents).values({
        actorId: null,
        actorKind: "system",
        action: "sso.domain-lost",
        target: row.domain,
        details: { connectionId: row.connectionId },
      });
    }
  }
  const s = (await loadSettings(db, siteName)).singleSignOn;
  if ([...lost].some((id) => s.connections.find((c) => c.id === id)?.on))
    await applyChange(
      db,
      { id: null, kind: "system" },
      "singleSignOn",
      { connections: s.connections.map((c) => (lost.has(c.id) ? { ...c, on: false } : c)) },
      { siteName },
    );
  const keep = s.connections.map((c) => c.id);
  await removeUnused(db, keep);
  await removeUnusedDomains(db, keep);
  await removeUnusedState(db, keep);
}

export const singleSignOn: Integration = {
  id: "sso",
  name: "Organisation sign-in",
  term: "Single sign-on · OpenID Connect or SAML",
  description:
    "People sign in with their work or membership login, such as Microsoft 365, Google or a member portal.",
  path: SSO_TAB,

  async status(services) {
    const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
    if (connections.length === 0)
      return {
        label: "Not set up yet: everyone signs in with an emailed link.",
        tone: "off",
        state: "off",
        setUp: false,
      };
    const on = connections.filter((c) => c.on);
    const refused = new Set((await refusedConnections(services.db)).map((r) => r.connectionId));
    if (on.some((c) => refused.has(c.id)))
      return {
        label: "A login service is refusing this site, so people can't sign in that way.",
        tone: "warn",
        state: "needs",
        setUp: true,
      };
    if (on.length === 0)
      return {
        label: `${connections.length === 1 ? "1 sign-in is set up, but it is switched off" : `${connections.length} sign-ins are set up, but none is switched on`}. Choose ${connections.length === 1 ? "it" : "one"} on Organisation sign-in to switch it on.`,
        tone: "off",
        state: "off",
        setUp: true,
      };
    const any = on.filter((c) => c.scope === "any").length;
    return {
      label: `${on.length === 1 ? "1 sign-in is" : `${on.length} sign-ins are`} switched on.${any ? ` ${any === 1 ? "1 of them accepts" : `${any} of them accept`} any email address its login service vouches for.` : ""}`,
      tone: any ? "warn" : "ok",
      state: "on",
      setUp: true,
    };
  },

  async attention(db, can) {
    if (!can("settings.manage")) return [];
    const { connections } = (await loadSettings(db)).singleSignOn;
    const out: IntegrationAttention[] = [];
    const refused = (await refusedConnections(db))
      .map((r) => ({ r, c: connections.find((c) => c.id === r.connectionId) }))
      .filter((x) => x.c && x.r.refusedSince);
    const first = refused[0];
    if (first?.c && first.r.refusedSince)
      out.push({
        id: "sso.refused",
        tone: "red",
        count: refused.length,
        one: "organisation sign-in is failing: its login service refuses this site",
        many: "organisation sign-ins are failing: their login services refuse this site",
        detail: `Sign-ins through ${first.c.name} have failed since ${time(first.r.refusedSince)}, and people who use it can't sign in until this is fixed. The usual cause is a client secret (the password this site uses with the login service) that has run out: make a new one in the login service, enter it under Change, then test the connection.`,
        go: "Check the organisation sign-in",
        href: SSO_TAB,
      });
    const lost = (await lostDomains(db)).filter((d) => connections.some((c) => c.id === d.connectionId));
    const l = lost[0];
    if (l)
      out.push({
        id: "sso.domain-lost",
        tone: "red",
        count: lost.length,
        one: "email domain is no longer proved, so its organisation sign-in was switched off",
        many: "email domains are no longer proved, so their organisation sign-ins were switched off",
        detail: `The record that proves your organisation owns ${l.domain} has gone from the domain's DNS settings (the internet settings for the domain, kept by whoever looks after it). Ask them to add the record again, then switch the sign-in back on.`,
        go: "Prove the domain again",
        href: `${SSO_TAB}/${l.connectionId}/domains/${l.domain}`,
      });
    return out;
  },

  async hourly({ db, siteName, now }) {
    await hourlyDomains(db, siteName, now);
  },

  async heldAbout(db, userId) {
    const rows = await peopleRows(db, userId);
    if (rows.length === 0) return {};
    const { connections } = (await loadSettings(db)).singleSignOn;
    return {
      singleSignOn: rows.map((r) => ({
        connection: connections.find((c) => c.id === r.connectionId)?.name ?? "A connection since removed",
        firstSignedIn: r.firstAt,
        lastSignedIn: r.lastAt,
        signIns: r.signIns,
      })),
    };
  },

  async erase(tx, userId) {
    await erasePeople(tx, userId);
  },
};
