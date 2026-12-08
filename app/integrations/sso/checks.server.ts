import { eq } from "drizzle-orm";
import { allUserTypes, type CustomType } from "~/config/permissions";
import type { Actor } from "~/config/store.server";
import { auditEvents, settings as settingsTable } from "~/db/schema";
import type { Database } from "~/server/db";
import { certificateInfo } from "./certificate";
import {
  CONFIRM_MINUTES,
  FORBIDDEN_NEW_PERMISSIONS,
  FORBIDDEN_NEW_TYPES,
  type SingleSignOnSettings,
  type SsoConnection,
  singleSignOnSchema,
} from "./config";
import { allProved, ensureDomains } from "./domains.server";
import { connectionsWithSecret } from "./secrets.server";

/**
 * Single sign-on's own checks on its section of the configuration model (decision 44), run inside the core's one
 * route for changing settings, so a change and its undo are checked the same way.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const parse = (v: unknown): SingleSignOnSettings => {
  const r = singleSignOnSchema.safeParse(v);
  return r.success ? r.data : { connections: [] };
};

/** The organisation's own user types, read inside the change's transaction. */
async function customTypes(tx: Tx): Promise<CustomType[]> {
  const [row] = await tx.select().from(settingsTable).where(eq(settingsTable.key, "userTypes")).limit(1);
  const custom = (row?.value as { custom?: CustomType[] } | undefined)?.custom;
  return Array.isArray(custom) ? custom : [];
}

/** Why a user type can't be given to new people, or null when it can. */
export function newTypeProblem(key: string, custom: readonly CustomType[]): string | null {
  if ((FORBIDDEN_NEW_TYPES as readonly string[]).includes(key))
    return "New people can't be made administrators. Choose another user type.";
  const t = allUserTypes(custom).find((x) => x.key === key);
  if (!t) return "Choose a user type from the list.";
  if (t.permissions.some((p) => (FORBIDDEN_NEW_PERMISSIONS as readonly string[]).includes(p)))
    return `${t.label} can change settings or manage people, so new people can't be given it. Choose another user type.`;
  return null;
}

/**
 * An untied connection that needs a fresh confirmation: newly on, or on with its trust changed (which login service
 * it trusts: for OpenID Connect its issuer and client ID; for SAML its entity ID and signing certificates; and for
 * both, which addresses it accepts).
 */
export function needsConfirmation(before: SsoConnection | undefined, after: SsoConnection): boolean {
  if (!after.on || after.scope !== "any") return false;
  if (!before?.on || before.scope !== "any") return true;
  return (
    before.issuer !== after.issuer ||
    before.clientId !== after.clientId ||
    before.samlCertificates.join(" ") !== after.samlCertificates.join(" ") ||
    before.trustEmails !== after.trustEmails
  );
}

/** Why a SAML connection can't be switched on, or null: every certificate run out, or untied without the tick. */
export function samlSwitchOnProblem(c: SsoConnection, now = new Date()): string | null {
  if (c.kind !== "saml") return null;
  const ends = c.samlCertificates.map((x) => certificateInfo(x)?.notAfter.getTime() ?? 0);
  if (ends.every((t) => t < now.getTime()))
    return `${c.name}'s signing certificate has run out. Enter the login service's current certificate, or read its details again.`;
  if (c.scope === "any" && !c.trustEmails)
    return `${c.name} isn't tied to email domains, and SAML doesn't say whether the login service checked an email address. Tick "The login service checks every email address" before switching it on, if it does.`;
  return null;
}

/** True when the confirmation was given in the preview, within the last CONFIRM_MINUTES. */
export function freshlyConfirmed(c: SsoConnection, now = new Date()): boolean {
  const at = Date.parse(c.anyConfirmedAt);
  return (
    Number.isFinite(at) && at <= now.getTime() + 60_000 && now.getTime() - at <= CONFIRM_MINUTES * 60_000
  );
}

export async function singleSignOnProblem(
  tx: Tx,
  beforeValue: unknown,
  afterValue: unknown,
  now = new Date(),
  /** For a preview: the confirmation taken as given, and a secret typed now as entered for this connection. */
  assume: { assumeConfirmed?: boolean; assumeSecret?: string } = {},
): Promise<Record<string, string> | null> {
  const before = parse(beforeValue);
  const after = parse(afterValue);
  const custom = await customTypes(tx);
  const secrets = await connectionsWithSecret(tx);
  // Each domain has its record to prove, so the checks below can see whether it is proved.
  await ensureDomains(tx, after.connections);
  for (const c of after.connections) {
    const was = before.connections.find((b) => b.id === c.id);
    if (c.newPeople && (!was || was.newType !== c.newType || !was.newPeople)) {
      const p = newTypeProblem(c.newType, custom);
      if (p) return { newType: p };
    }
    if (!c.on) continue;
    if (c.kind === "oidc" && !secrets.has(c.id) && assume.assumeSecret !== c.id)
      return { on: `${c.name} can be switched on once its client secret is entered.` };
    // Checked when it is switched on or its SAML details change, so a certificate running out later doesn't stop
    // changes to other connections.
    const samlChanged =
      !was?.on ||
      was.samlCertificates.join(" ") !== c.samlCertificates.join(" ") ||
      was.scope !== c.scope ||
      was.trustEmails !== c.trustEmails;
    const saml = samlChanged ? samlSwitchOnProblem(c, now) : null;
    if (saml) return { on: saml };
    if (c.scope === "domains" && !(await allProved(tx, c)))
      return {
        on: `${c.name} can be switched on once each of its email domains is proved, so nobody can claim a domain they don't control.`,
      };
    if (needsConfirmation(was, c) && !assume.assumeConfirmed && !freshlyConfirmed(c, now))
      return {
        on: `${c.name} isn't tied to email domains, so switching it on needs your confirmation in the preview that its login service may vouch for any email address.`,
      };
  }
  return null;
}

/** After a change is saved: each untied connection trusted for any address, recorded in the audit log in its own words. */
export async function singleSignOnApplied(tx: Tx, actor: Actor, beforeValue: unknown, afterValue: unknown) {
  const before = parse(beforeValue);
  const after = parse(afterValue);
  for (const c of after.connections) {
    const was = before.connections.find((b) => b.id === c.id);
    if (needsConfirmation(was, c))
      await tx.insert(auditEvents).values({
        actorId: actor.id,
        actorKind: actor.kind,
        action: "sso.any-email-trusted",
        target: c.name,
        details: {
          connectionId: c.id,
          issuer: c.issuer,
          checkedAddressesOnly: !c.trustEmails,
          confirmedAt: c.anyConfirmedAt,
        },
      });
    if (was?.on && !c.on)
      await tx.insert(auditEvents).values({
        actorId: actor.id,
        actorKind: actor.kind,
        action: "sso.switched-off",
        target: c.name,
        details: { connectionId: c.id },
      });
    else if (c.on && !was?.on)
      await tx.insert(auditEvents).values({
        actorId: actor.id,
        actorKind: actor.kind,
        action: "sso.switched-on",
        target: c.name,
        details: { connectionId: c.id, covers: c.scope === "any" ? "any address" : c.domains },
      });
  }
}
