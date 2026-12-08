import { sql } from "drizzle-orm";
import { data, type MiddlewareFunction, redirect } from "react-router";
import type { TourPlaces } from "~/config/demo-tours";
import {
  NOT_SAVED_WORDS,
  VISITOR_ACCOUNTS,
  VISITOR_ENTRIES_PER_15_MINUTES,
  type VisitorKind,
  visitorNeedsIntent,
  visitorPath,
  visitorVerdict,
} from "~/config/demo-visitors";
import { user } from "~/db/schema";
import { emailIs } from "~/server/people-store.server";
import { clientAddress, limitKey, withinLimit } from "~/server/rate-limit.server";
import { type AppServices, servicesContext } from "~/server/services";

/**
 * The server side of the visitor demo (app/config/demo-visitors.ts, decision 0030). It runs before every page,
 * form and address of the site, so whatever asks for a change, the rules decide: open changes go ahead, "try" changes
 * get an answer that keeps nothing, and everything else is refused with words saying it is locked on purpose.
 */
export const visitorDemoMiddleware: MiddlewareFunction<Response> = async ({ request, context }, next) => {
  const services = context.get(servicesContext);
  if (!services.demoVisitors) return next();
  const raw = new URL(request.url);
  const path = visitorPath(raw.pathname);
  // The terms and welcome pages are not part of the demo: its made-up people are never asked.
  if (request.method === "GET" && /^\/(consent|welcome)$/.test(path)) throw redirect("/home");
  const intent = request.method === "POST" && visitorNeedsIntent(path) ? await intentOf(request.clone()) : "";
  const verdict = visitorVerdict(request.method, path, intent);
  if (verdict.kind === "open") return next();
  if (verdict.kind === "try") return pretend(request, path);
  // A page or a form (a browser's own request, or React Router's): the error page says it plainly. Anything else
  // (the pages' own scripts, other systems) gets the same words as JSON.
  if (raw.pathname.endsWith(".data") || (request.headers.get("accept") ?? "").includes("text/html"))
    throw data(verdict.message, { status: 403 });
  return Response.json({ ok: false, locked: true, message: verdict.message }, { status: 403 });
};

async function intentOf(request: Request): Promise<string> {
  try {
    return String((await request.formData()).get("intent") ?? "");
  } catch {
    return "";
  }
}

/**
 * The answer to a change that is tried but not kept. Taking a course in a visitor demo runs in the browser (the
 * course page marks exams there, as a preview does; practice is marked by the server, which keeps nothing on the
 * demo), so these answers are for anything that still reports in; the course builder's saving is told the save went
 * through, so the author can carry on editing.
 */
async function pretend(request: Request, path: string): Promise<Response> {
  if (/\/(time|place)$/.test(path)) return new Response(null, { status: 204 });
  if (/\/save$/.test(path)) {
    let rev = 0;
    try {
      rev = Number(((await request.json()) as { rev?: unknown }).rev) || 0;
    } catch {
      rev = 0;
    }
    return Response.json({ ok: true, rev: rev + 1, demo: true });
  }
  return Response.json({ ok: false, demo: true, message: `${NOT_SAVED_WORDS}.` });
}

export type EntryResult = { ok: true; headers: Headers; to: string } | { ok: false; message: string };

/**
 * Signs a visitor in as one of the four made-up people, with a short sign-in that ends when the browser closes.
 * Many visitors may share one account at once: nothing they do is kept, so they cannot affect each other.
 */
export async function enterAsVisitor(
  services: AppServices,
  request: Request,
  kind: VisitorKind,
): Promise<EntryResult> {
  if (!services.demoVisitors) return { ok: false, message: "This is not the demo." };
  const address = clientAddress(request);
  if (
    !(await withinLimit(
      services.db,
      await limitKey("demo:enter", address),
      VISITOR_ENTRIES_PER_15_MINUTES,
      15 * 60,
    ))
  )
    return {
      ok: false,
      message: "Lots of visits from your network just now. Wait a few minutes, then try again.",
    };
  const account = VISITOR_ACCOUNTS[kind];
  const [found] = await services.db
    .select({ id: user.id })
    .from(user)
    .where(await emailIs(account.email))
    .limit(1);
  if (!found) return { ok: false, message: "The demo is not ready yet. Try again in a few minutes." };
  const { headers } = await services.auth.api.enterAsVisitor({
    body: { email: account.email },
    headers: request.headers,
    returnHeaders: true,
  });
  const cookies = new Headers();
  for (const c of headers.getSetCookie()) cookies.append("Set-Cookie", c);
  return { ok: true, headers: cookies, to: account.lands };
}

/** For the sign-in page's action: gets the visitor in, or says why not. */
export async function visitorEntryAction(services: AppServices, request: Request, kind: unknown) {
  if (typeof kind !== "string" || !Object.hasOwn(VISITOR_ACCOUNTS, kind))
    return { message: "Choose who to look around as." };
  const r = await enterAsVisitor(services, request, kind as VisitorKind);
  if (!r.ok) return { message: r.message };
  throw redirect(r.to, { headers: r.headers });
}

/** Which of the four made-up people is signed in, from their email address; null for anyone else. */
export function visitorKindOf(email: string): VisitorKind | null {
  const found = (Object.keys(VISITOR_ACCOUNTS) as VisitorKind[]).find(
    (k) => VISITOR_ACCOUNTS[k].email === email.toLowerCase(),
  );
  return found ?? null;
}

/**
 * The demo's own places its tours start on (app/config/demo-tours.ts): a course for the builder that is not in review
 * (so its publishing stage is there to see), the course in review with its open round, the course this person is part
 * way through, and the team they manage. Read only on the visitor demo.
 */
export async function tourPlaces(
  db: AppServices["db"],
  userId: string,
  team: string | null,
  addons = false,
): Promise<TourPlaces> {
  const first = async (query: ReturnType<typeof sql>) =>
    ((await db.execute(query)).rows[0] as { id?: string } | undefined)?.id ?? null;
  return {
    course: await first(
      sql`select id from courses where is_template = false and state <> 'in_review' order by title limit 1`,
    ),
    review: await first(
      sql`select c.id from courses c join review_rounds r on r.course_id = c.id and r.closed_at is null
          where c.is_template = false and c.state = 'in_review' order by c.title limit 1`,
    ),
    learn: await first(
      sql`select e.course_id as id from enrolments e join courses c on c.id = e.course_id
          where e.user_id = ${userId} and e.status = 'active'
          order by (e.started_at is not null and e.completed_at is null) desc, c.title limit 1`,
    ),
    team,
    addons,
  };
}
