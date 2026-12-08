import { and, eq } from "drizzle-orm";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { loadSettings } from "~/config/store.server";
import { user } from "~/db/schema";
import { requireIntegrations } from "~/integrations/guard.server";
import { emailSignInLink } from "~/server/accounts.server";
import { limitKey, withinLimit } from "~/server/rate-limit.server";
import { servicesContext } from "~/server/services";
import { getUser } from "~/server/session.server";
import { ProviderError } from "../provider";
import { type Purchase, refreshPurchase } from "../purchases.server";
import { purchases } from "../schema";
import type { Route } from "./+types/done";

/**
 * "Payment received" (decision 42): where Stripe sends a buyer back after paying. Anyone can open this address, so
 * it checks the payment with Stripe before saying anything, never signs anyone in and shows the email address only
 * in part. A signed-in buyer goes on to Learning, with the course first.
 */

const SESSION = /^cs_(test|live)_[A-Za-z0-9]{10,250}$/;

/** "s•••@northfield.example": enough to recognise, not enough to learn the address. */
export function partEmail(email: string | null): string {
  if (!email) return "the address you gave Stripe";
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}

async function find(db: Parameters<typeof refreshPurchase>[0]["db"], courseId: string, session: string) {
  if (!SESSION.test(session) || !/^[0-9a-f-]{36}$/.test(courseId)) return null;
  const [p] = await db
    .select()
    .from(purchases)
    .where(and(eq(purchases.stripeSessionId, session), eq(purchases.courseId, courseId)))
    .limit(1);
  return p ?? null;
}

type Shown = "paid" | "waiting" | "checking" | "failed" | "unknown" | "unreachable";

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const url = new URL(request.url);
  const session = url.searchParams.get("session") ?? "";
  let p: Purchase | null = await find(services.db, params.courseId, session);
  let shown: Shown = "unknown";
  if (p) {
    try {
      // Stripe's own word, asked now: what the browser says is never enough.
      p =
        (await refreshPurchase(
          {
            db: services.db,
            secret: services.secret,
            baseURL: services.baseURL,
            siteName: services.siteName,
            auth: services.auth,
            email: services.email,
            demoVisitors: services.demoVisitors,
          },
          p.id,
          "return",
        )) ?? p;
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      shown = "unreachable";
    }
    if (shown !== "unreachable")
      shown = ["paid", "part-refunded", "disputed"].includes(p.state)
        ? "paid"
        : p.state === "waiting"
          ? "waiting"
          : p.state === "failed"
            ? "failed"
            : "checking";
    const me = await getUser(services, request);
    if (shown === "paid" && me && me.id === p.userId) throw redirect(`/learning?bought=${p.courseId}`);
  }
  // The site's name as its settings give it, and the name its emails come from, as the emails themselves use them.
  const settings = await loadSettings(services.db, services.siteName);
  return {
    shown,
    course: p?.courseTitle ?? "",
    courseId: params.courseId,
    session: p ? session : "",
    email: partEmail(p?.buyerEmail ?? null),
    siteName: settings.site.name,
    sender: settings.emailLook.senderName.trim() || settings.site.name,
    testMode: Boolean(p?.testMode),
  };
}

/** Sends the sign-in link again, to the account the purchase is for: never to an address given here. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const form = await request.formData();
  const p = await find(services.db, params.courseId, String(form.get("session") ?? ""));
  if (!p?.userId || !["paid", "part-refunded", "disputed"].includes(p.state))
    throw data("Page not found", { status: 404 });
  if (!(await withinLimit(services.db, await limitKey("buy:resend", p.id), 3, 15 * 60)))
    return {
      sent: false,
      message: "The link has been sent a few times already. Wait 15 minutes and try again.",
    };
  // The account's own address now, which may differ from the one given to Stripe.
  const [u] = await services.db
    .select({ email: user.email, banned: user.banned })
    .from(user)
    .where(eq(user.id, p.userId))
    .limit(1);
  if (u && !u.banned) await emailSignInLink(services, { email: u.email, next: `/learn/${p.courseId}` });
  return { sent: true, message: `We've sent a new sign-in link to ${partEmail(u?.email ?? null)}.` };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData?.shown === "paid" ? "Payment received" : "Your payment";
  return [{ title: `${title} | ${loaderData?.siteName ?? ""}` }];
}

const WORDS: Record<Shown, { title: string; text: (d: { course: string; email: string }) => string }> = {
  paid: {
    title: "Payment received",
    text: (d) =>
      `${d.course} is yours. To start, check your email: we've sent a sign-in link to ${d.email}. It works once and expires soon.`,
  },
  waiting: {
    title: "Waiting for the payment",
    text: (d) =>
      `Your payment for ${d.course} takes a little time to clear. We'll email ${d.email} as soon as it does, and the course is yours then.`,
  },
  checking: {
    title: "Checking your payment",
    text: () => "We haven't heard from Stripe yet. Wait a moment, then reload this page.",
  },
  failed: {
    title: "Your payment didn't go through",
    text: () => "You haven't been charged. You can try again from the course's page.",
  },
  unknown: {
    title: "We couldn't find that payment",
    text: () => "If you have paid, check your email for a message from us.",
  },
  unreachable: {
    title: "Checking your payment",
    text: () =>
      "We can't reach Stripe just now to check your payment. If you paid, the course will be yours shortly: check your email.",
  },
};

export default function Done({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const busy = useNavigation().state !== "idle";
  const w = WORDS[d.shown];
  return (
    <div className="k-plain flex items-center justify-center px-4 py-10">
      <div className="k-card w-full max-w-[380px] px-8 py-8">
        <p className="mb-8 truncate text-base font-semibold tracking-tight">{d.siteName}</p>
        <div role="status">
          <h1 className="mb-2 text-2xl font-semibold tracking-[-0.022em]">{w.title}</h1>
          <p className="mb-6 text-sm leading-relaxed text-(--tx2)" data-done-text="">
            {w.text(d)}
          </p>
          {d.testMode && <p className="k-tag k-tag-warn mb-4">Test mode: no real money was taken</p>}
        </div>
        {d.shown === "paid" && (
          <>
            <p className="mb-5 text-sm leading-relaxed text-(--tx2)">
              Stripe emails your receipt separately. Nothing from us after a couple of minutes? Look in your
              spam or junk folder. The email comes from {d.sender}.
            </p>
            <Form method="post" className="mb-3">
              <input type="hidden" name="session" value={d.session} />
              <button type="submit" className="k-btn k-btn-alt w-full" disabled={busy}>
                Send the sign-in link again
              </button>
            </Form>
            {actionData && (
              <p role="status" className="mb-3 text-sm">
                {actionData.message}
              </p>
            )}
          </>
        )}
        <Link to={`/courses/${d.courseId}`} className="k-btn k-btn-alt w-full">
          Back to the course
        </Link>
      </div>
    </div>
  );
}
