import { allUserTypes, userTypeOf } from "~/config/permissions";
import { sectionHash } from "~/config/section-hash";
import { type Actor, applyChange, loadSettings, previewChange } from "~/config/store.server";
import type { AppServices } from "~/server/services";
import { needsConfirmation, newTypeProblem, singleSignOnProblem } from "./checks.server";
import {
  describeSingleSignOnChange,
  FORBIDDEN_NEW_PERMISSIONS,
  FORBIDDEN_NEW_TYPES,
  type PreviewData,
  type SingleSignOnSettings,
  type SsoConnection,
} from "./config";
import { removeUnusedDomains } from "./domains.server";
import { commitPending, dropPending, holdPending, pendingHint, removeUnused } from "./secrets.server";
import { removeUnusedState } from "./state.server";

/**
 * The administrator's side of single sign-on (decision 44): previewing and saving a change to the connections
 * through the configuration model, with the client secret held encrypted while the preview is checked.
 */

type Services = Pick<AppServices, "db" | "secret" | "siteName">;

/** A user type's name, for the preview and the cards. */
export async function typeNames(services: Services) {
  const custom = (await loadSettings(services.db, services.siteName)).userTypes.custom;
  return (key: string) => userTypeOf(key, custom).label;
}

/** The user types new people may be given: never an administrator, or anyone who changes settings or manages people. */
export async function typesForNewPeople(services: Services) {
  const custom = (await loadSettings(services.db, services.siteName)).userTypes.custom;
  return allUserTypes(custom)
    .filter(
      (t) =>
        !(FORBIDDEN_NEW_TYPES as readonly string[]).includes(t.key) &&
        !t.permissions.some((p) => (FORBIDDEN_NEW_PERMISSIONS as readonly string[]).includes(p)) &&
        !newTypeProblem(t.key, custom),
    )
    .map((t) => ({ key: t.key, label: t.label }));
}

export type PreviewResult =
  | { ok: true; preview: PreviewData }
  | { ok: false; errors: Record<string, string> };

/** Checks a change to the connections and says what it would do, without saving it. */
export async function previewConnections(
  services: Services,
  actor: Actor,
  connections: SsoConnection[],
  o: { connectionId: string; secret?: string },
): Promise<PreviewResult> {
  const p = await previewChange(services.db, "singleSignOn", { connections }, services.siteName);
  if (!p.ok) return { ok: false, errors: p.errors };
  const before = p.before as SingleSignOnSettings;
  const after = p.after as SingleSignOnSettings;
  const confirm = after.connections
    .filter((c) =>
      needsConfirmation(
        before.connections.find((b) => b.id === c.id),
        c,
      ),
    )
    .map((c) => c.name);
  // The same checks as Save, taking the confirmation as given and any secret typed now as entered.
  const problem = await services.db.transaction((tx) =>
    singleSignOnProblem(tx, before, after, new Date(), {
      assumeConfirmed: true,
      ...(o.secret ? { assumeSecret: o.connectionId } : {}),
    }),
  );
  if (problem) return { ok: false, errors: problem };
  if (actor.id) {
    await dropPending(services.db, actor.id);
    if (o.secret) await holdPending(services.db, services.secret, actor.id, o.secret);
  }
  const lines = p.changes.length ? describeSingleSignOnChange(before, after, await typeNames(services)) : [];
  return {
    ok: true,
    preview: {
      lines,
      after: JSON.stringify(after.connections),
      since: await sectionHash(before),
      confirm,
      secret: actor.id ? await pendingHint(services.db, actor.id) : null,
      connectionId: o.connectionId,
    },
  };
}

export type SaveResult =
  | { ok: true; changeId: string | null; secret: boolean }
  | { ok: false; errors: Record<string, string>; stale?: boolean };

/**
 * Saves what the administrator checked in the preview. The confirmation for an untied connection is the tick box in
 * the preview: its time is set here, never taken from the page. Switching a connection off clears it, so switching
 * an untied one on again needs a new one.
 */
export async function saveConnections(
  services: Services,
  actor: Actor,
  form: FormData,
  now = new Date(),
): Promise<SaveResult> {
  let posted: unknown;
  try {
    posted = JSON.parse(String(form.get("after") ?? "[]"));
  } catch {
    return { ok: false, errors: { _: "The change could not be read. Preview it again." } };
  }
  if (!Array.isArray(posted))
    return { ok: false, errors: { _: "The change could not be read. Preview it again." } };
  const before = (await loadSettings(services.db, services.siteName)).singleSignOn;
  const confirmed = form.get("confirmAny") === "yes";
  const since = String(form.get("since") ?? "");
  const connections = (posted as SsoConnection[]).map((c) => {
    const was = before.connections.find((b) => b.id === c.id);
    const anyConfirmedAt = !c.on
      ? ""
      : confirmed && needsConfirmation(was, c)
        ? now.toISOString()
        : (was?.anyConfirmedAt ?? "");
    return { ...c, anyConfirmedAt };
  });
  const r = await applyChange(
    services.db,
    actor,
    "singleSignOn",
    { connections },
    { siteName: services.siteName, ...(since ? { unchangedSince: since } : {}) },
  );
  if (!r.ok) return { ok: false, errors: r.errors, ...(r.stale ? { stale: true } : {}) };
  // A removed connection's client secret, domain proofs and state go at once, not at the next hourly check.
  const keep = connections.map((c) => c.id);
  await removeUnused(services.db, keep);
  await removeUnusedDomains(services.db, keep);
  await removeUnusedState(services.db, keep);
  const id = String(form.get("connectionId") ?? "");
  const c = connections.find((x) => x.id === id);
  const secret = c ? await commitPending(services.db, services.secret, actor, c) : false;
  return { ok: true, changeId: r.changeId, secret };
}
