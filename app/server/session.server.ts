import { eq } from "drizzle-orm";
import { data, redirect } from "react-router";
import { VISITOR_IDLE_MINUTES, VISITOR_SESSION_HOURS } from "~/config/demo-visitors";
import { safeNext } from "~/config/next";
import type { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { session as sessions } from "~/db/schema";
import { remember, scopeOf } from "~/server/request-cache";
import type { AppServices } from "~/server/services";
import { type CheckStage, checkNeeded, checkStage, hasAdminRights } from "~/server/sign-in-check.server";
import { staffRules } from "~/server/test-sign-ins";
import { endViewAs, viewFor } from "~/server/view-as.server";

export type SignedInUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  /** Set while an administrator views the site as this learner: the site refuses every change. */
  viewOnly?: boolean;
  /** Set on the visitor demo (decision 0030): pages write nothing when they open. */
  demoVisitor?: boolean;
  viewer?: { id: string; name: string };
  /** The session's own id, for what is tied to this one sign-in (the key for Back's list, ASVS 8.2.2). */
  sessionId?: string;
  /** When this sign-in ends, so the page can warn beforehand (WCAG 2.2.1; app/components/session-warning.tsx). */
  limits?: SessionLimits;
};

/**
 * When a sign-in ends: after `idleMinutes` with no request (null: never), and at `endsAt` whatever happens. The
 * page warns before either (WCAG 2.2 2.2.1, timing adjustable): staying signed in moves the idle end on; the
 * overall end cannot be moved (ASVS 3.3.2), so the warning says when it is and that signing in again is quick.
 */
export type SessionLimits = { idleMinutes: number | null; endsAt: string };

/** The state of a sign-in for the warning: when it ends for inactivity (if it does) and overall. */
export type SessionState = { idleEndsAt: string | null; endsAt: string };

/** When a session ends, from when it began and was last active, by the rules that apply to it. */
export function sessionEnds(
  s: { createdAt: Date; updatedAt: Date },
  rules: { days: number; idleMinutes: number | null },
): SessionState {
  return {
    idleEndsAt:
      rules.idleMinutes === null
        ? null
        : new Date(s.updatedAt.getTime() + rules.idleMinutes * 60_000).toISOString(),
    endsAt: new Date(s.createdAt.getTime() + rules.days * 86_400_000).toISOString(),
  };
}

/**
 * The Clear-Site-Data header a sign-out sends (ASVS 8.2.3): the browser drops every copy of the site's pages and
 * files it kept. The tab's storage is cleared by the page shown signed out, which keeps display choices such as
 * light or dark (app/lib/trail.ts, forgetAll).
 */
export const SIGNED_OUT_CLEAR = '"cache"';

/** How long a session may last and stay idle (docs/features/sign-in-and-sessions.md), as pure rules. */
export function sessionVerdict(
  s: { createdAt: Date; updatedAt: Date },
  rules: { days: number; idleMinutes: number | null },
  now = new Date(),
): "ok" | "expired" | "idle" {
  if (now.getTime() - s.createdAt.getTime() > rules.days * 86_400_000) return "expired";
  if (rules.idleMinutes !== null && now.getTime() - s.updatedAt.getTime() > rules.idleMinutes * 60_000)
    return "idle";
  return "ok";
}

/** Staff for session rules: any user type with administration rights, and group managers. */
export const isStaffType = (role: string | null | undefined, custom: Parameters<typeof userTypeOf>[1]) =>
  hasAdminRights(role, custom ?? []);

type Session = NonNullable<Awaited<ReturnType<AppServices["auth"]["api"]["getSession"]>>>;

/**
 * The current session, if it is still within the site's limits: too old or idle too long ends it. Otherwise it is
 * marked as active (at most once a minute), so idle time counts from the last request.
 */
export async function currentSession(
  services: AppServices,
  request: Request,
  /** False to look without counting it as activity: the page asking how long is left (session-state.ts). */
  touch = true,
): Promise<{
  result: Session | null;
  reason: "expired" | "idle" | null;
  idleMinutes?: number | null;
  /** The second sign-in check (decision 0034): "passed" when it is done or not asked of this user type. */
  check?: CheckStage;
  limits?: SessionLimits;
  state?: SessionState;
}> {
  // Asked once per request: the page's frame and the page itself both want to know who is signed in.
  return remember(`session:${scopeOf(services.db)}:${touch}:${request.headers.get("cookie") ?? ""}`, () =>
    readSession(services, request, touch),
  );
}

async function readSession(services: AppServices, request: Request, touch: boolean) {
  // The settings are asked for while the sign-in is looked up, rather than after it.
  const settingsLoad = loadSettings(services.db, services.siteName);
  settingsLoad.catch(() => {});
  const result = await services.auth.api.getSession({ headers: request.headers });
  if (!result) return { result: null, reason: null };
  const settings = await settingsLoad;
  const staff = isStaffType((result.user as { role?: string | null }).role, settings.userTypes.custom);
  const s = settings.sessions;
  const now = new Date();
  // A visitor demo's sign-ins are short, whoever the visitor looks round as (decision 0030).
  const rules = services.demoVisitors
    ? { days: VISITOR_SESSION_HOURS / 24, idleMinutes: VISITOR_IDLE_MINUTES }
    : staff
      ? staffRules(s, services.testSignIns)
      : { days: s.learnerDays, idleMinutes: s.learnerIdleMinutes };
  const verdict = sessionVerdict(
    { createdAt: new Date(result.session.createdAt), updatedAt: new Date(result.session.updatedAt) },
    rules,
    now,
  );
  if (verdict !== "ok") {
    await services.db.delete(sessions).where(eq(sessions.id, result.session.id));
    return { result: null, reason: verdict, idleMinutes: rules.idleMinutes };
  }
  let activeAt = new Date(result.session.updatedAt);
  if (touch && now.getTime() - activeAt.getTime() > 60_000) {
    await services.db.update(sessions).set({ updatedAt: now }).where(eq(sessions.id, result.session.id));
    activeAt = now;
  }
  const state = sessionEnds({ createdAt: new Date(result.session.createdAt), updatedAt: activeAt }, rules);
  const limits = { idleMinutes: rules.idleMinutes, endsAt: state.endsAt };
  const role = (result.user as { role?: string | null }).role;
  const check =
    !services.demoVisitors && checkNeeded(role, s.checkTypes, settings.userTypes.custom)
      ? await checkStage(services.db, result.session.id, result.user.id)
      : "passed";
  return { result, reason: null, check, limits, state };
}

/** The second check's page, coming back to the page they were going to afterwards. */
export function checkAddress(request: Request) {
  if (request.method !== "GET") return "/sign-in/check";
  const url = new URL(request.url);
  url.searchParams.delete("_routes");
  const path = url.pathname.replace(/\.data$/, "").replace(/^\/_root$/, "/");
  const next = safeNext(path + (url.searchParams.size ? `?${url.searchParams}` : ""), "");
  return next && next !== "/home" ? `/sign-in/check?${new URLSearchParams({ next })}` : "/sign-in/check";
}

/** The signed-in user, or null. */
export async function getUser(services: AppServices, request: Request): Promise<SignedInUser | null> {
  const { result, check } = await currentSession(services, request);
  if (!result || check !== "passed") return null;
  const u = result.user as { id: string; email: string; name: string; role?: string | null };
  return { id: u.id, email: u.email, name: u.name, role: u.role ?? "learner" };
}

/** Where to send someone with no current session: the sign-in page, saying so when it was for inactivity. */
export function signedOutTo(
  reason: "expired" | "idle" | null,
  idleMinutes?: number | null,
  request?: Request,
) {
  const params = new URLSearchParams();
  if (reason === "idle") {
    params.set("signedOut", "idle");
    params.set("after", String(idleMinutes ?? ""));
  }
  // Remember the page they were going to (docs/features/learner-journey.md, section 4), for pages only.
  if (request && request.method === "GET") {
    const url = new URL(request.url);
    url.searchParams.delete("_routes");
    const path = url.pathname.replace(/\.data$/, "").replace(/^\/_root$/, "/");
    const next = safeNext(path + (url.searchParams.size ? `?${url.searchParams}` : ""), "");
    if (next && next !== "/home") params.set("next", next);
  }
  return params.size ? `/?${params}` : "/";
}

/** True when a page must write nothing as it opens: viewing as a learner, or the visitor demo. */
export const readOnly = (u: SignedInUser) => Boolean(u.viewOnly || u.demoVisitor);

/** The signed-in user, or a redirect to the sign-in page (saying so when they were signed out for inactivity). */
export async function requireUser(services: AppServices, request: Request): Promise<SignedInUser> {
  const { result, reason, idleMinutes, check, limits } = await currentSession(services, request);
  if (!result) throw redirect(signedOutTo(reason, idleMinutes, request));
  if (check !== "passed") throw redirect(checkAddress(request));
  const u = result.user as { id: string; email: string; name: string; role?: string | null };
  const me = {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role ?? "learner",
    sessionId: result.session.id,
    limits,
    ...(services.demoVisitors ? { demoVisitor: true } : {}),
  };
  // View as learner (docs/features/admin-completion.md, section 1): the learner side shows the learner, read-only;
  // administration stays the administrator's own, and opening it ends the view.
  const view = await viewFor(services.db, result.session.id);
  if (!view) return me;
  const path = new URL(request.url).pathname;
  if (/^\/(admin|manage)(\/|$)/.test(path)) {
    await endViewAs(services.db, result.session.id, "admin");
    return me;
  }
  if (request.method !== "GET" && request.method !== "HEAD")
    throw data(`You are viewing the site as ${view.person.name}. Nothing can be changed while you do.`, {
      status: 403,
    });
  return {
    id: view.person.id,
    email: view.person.email,
    name: view.person.name,
    role: view.person.role ?? "learner",
    viewOnly: true,
    viewer: { id: me.id, name: me.name },
    sessionId: me.sessionId,
    limits,
  };
}
