import { data, redirect } from "react-router";
import { loadSettings } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { BUY_MS, formTiming, STAMP_FIELD } from "~/server/form-timing";
import { coursePage } from "~/server/learning.server";
import { logWarning } from "~/server/log";
import { clientAddress, limitKey, withinLimit } from "~/server/rate-limit.server";
import { servicesContext } from "~/server/services";
import { getUser } from "~/server/session.server";
import { isCurrency } from "../config";
import { offersFor } from "../points.server";
import { startPurchase } from "../purchases.server";
import type { Route } from "./+types/buy";

/**
 * A course's buy link, /buy/<course> (decision 42). Opening it goes to where the course can be bought: its own page
 * for someone signed in, its public page for someone who isn't (or signing in first, for a course without one).
 * Posting to it starts the payment and sends the buyer to Stripe's own payment page.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const notFound = () => data("Page not found", { status: 404 });

/** Starting a payment: 10 an hour from one address for people not signed in, 30 an hour for each person. */
export const SIGNED_OUT_LIMIT = 10;
const SIGNED_IN_LIMIT = 30;
export const TOO_MANY =
  "Too many payments have been started from here in the last hour. You haven't been charged. Please try again later.";

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  if (!UUID.test(params.courseId)) throw notFound();
  const user = await getUser(services, request);
  if (user) throw redirect(`/learn/${params.courseId}/about#buy`);
  const open = await offersFor(services, [params.courseId], { signedOut: true });
  if (open.has(params.courseId)) throw redirect(`/courses/${params.courseId}#buy`);
  throw redirect(`/?next=${encodeURIComponent(`/learn/${params.courseId}/about`)}`);
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const courseId = params.courseId;
  if (!UUID.test(courseId)) throw notFound();
  const user = await getUser(services, request);
  // Back to the page Buy was on, saying why the payment did not start.
  const back = (problem: string) =>
    redirect(`${user ? `/learn/${courseId}/about` : `/courses/${courseId}`}?problem=${problem}#buy`, 303);
  if (user) {
    const found = await coursePage(services.db, user.id, courseId);
    if (found.kind !== "page") throw notFound();
    // Someone already on the course goes to it: nobody pays twice from here.
    if (found.page.status !== null) throw redirect(`/learn/${courseId}`, 303);
  }
  const offer = (await offersFor(services, [courseId], { signedOut: !user })).get(courseId);
  if (!offer) throw notFound();
  const form = await request.formData();
  // From the course's own page, at a person's speed (ASVS 11.1.2, app/server/form-timing.ts): a Buy sent with no
  // stamp of the site's own, or faster than a person could read the offer, starts no payment and is logged.
  const timing = await formTiming(form.get(STAMP_FIELD), services.secret, BUY_MS);
  if (timing !== "ok") {
    logWarning("form.refused", { form: "buy", why: timing });
    throw back(timing === "too-quick" ? "quick" : "reload");
  }
  if (offer.startNow && form.get("startNow") !== "yes") throw back("tick");
  const allowed = user
    ? await withinLimit(services.db, await limitKey("buy:person", user.id), SIGNED_IN_LIMIT, 3600)
    : await withinLimit(
        services.db,
        await limitKey("buy:ip", clientAddress(request)),
        SIGNED_OUT_LIMIT,
        3600,
      );
  if (!allowed) throw data(TOO_MANY, { status: 429, headers: { "Retry-After": "3600" } });
  const settings = (await loadSettings(services.db, services.siteName)).payments;
  if (!isCurrency(offer.currency)) throw notFound();
  const r = await startPurchase(
    { db: services.db, secret: services.secret, baseURL: services.baseURL, siteName: services.siteName },
    {
      courseId,
      courseTitle: offer.title,
      amount: offer.amount,
      currency: offer.currency,
      vat: settings.vat,
      stripeTax: settings.stripeTax,
      buyer: user ? { id: user.id, email: user.email } : null,
    },
  );
  if (!r.ok) throw back("unavailable");
  // Stripe's own hosted payment page; the site never sees the card.
  throw redirect(r.url, 303);
}
