import { data } from "react-router";
import { applyChange, loadSettings } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { requireStaff } from "~/server/admin.server";
import { getCourse } from "~/server/courses.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import { type CoursePrices, isCurrency, parseAmount, priceProblem } from "../config";
import type { Route } from "./+types/prices";

/**
 * Saving a course's price from the Price card (decision 42): at once, through the configuration model, so it is in
 * Change history with undo, and outside the course's versions, so it needs no review and no new version. For people
 * who can build courses; the course must let learners enrol themselves, and a public page needs a course everyone
 * can see (checked by the configuration model, for undo too).
 */

type Saved = { ok: boolean; message: string; changeId?: string | null; field?: string; priced?: boolean };

export async function loader() {
  throw data("Page not found", { status: 404 });
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor, access } = await requireStaff(services, request, "courses.manage");
  const form = await request.formData();
  if (form.get("intent") === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId") ?? ""),
      services.siteName,
    );
    return data<Saved>(r, { status: r.ok ? 200 : 409 });
  }
  const courseId = String(form.get("courseId") ?? "");
  const course = /^[0-9a-f-]{36}$/.test(courseId) ? await getCourse(services.db, courseId) : null;
  if (!course || course.isTemplate)
    return data<Saved>({ ok: false, message: "That course could not be found." }, { status: 404 });
  const current = (await loadSettings(services.db, services.siteName)).coursePrices;
  const prices: CoursePrices["prices"] = { ...current.prices };
  if (form.get("sell") !== "yes") {
    if (!prices[courseId]) return data<Saved>({ ok: true, message: "The course is free. Nothing changed." });
    delete prices[courseId];
  } else {
    const currency = String(form.get("currency") ?? "");
    if (!isCurrency(currency))
      return data<Saved>({ ok: false, message: "Choose a currency.", field: "currency" }, { status: 400 });
    const typed = String(form.get("amount") ?? "");
    const problem = priceProblem(typed, currency);
    const amount = parseAmount(typed);
    if (problem || amount === null)
      return data<Saved>(
        { ok: false, message: problem || "Enter a price, like 45.00.", field: "amount" },
        { status: 400 },
      );
    prices[courseId] = {
      title: course.doc.details.title || course.title,
      amount,
      currency,
      publicPage: form.get("publicPage") === "yes",
    };
  }
  const r = await applyChange(
    services.db,
    actor,
    "coursePrices",
    { prices },
    { siteName: services.siteName },
  );
  if (!r.ok)
    return data<Saved>(
      { ok: false, message: Object.values(r.errors)[0] ?? "Not saved.", field: "amount" },
      { status: 400 },
    );
  return data<Saved>({
    ok: true,
    changeId: r.changeId,
    priced: Boolean(r.changeId && prices[courseId]),
    message: r.changeId
      ? prices[courseId]
        ? "Price saved, and listed in Change history."
        : "The price is taken away: the course is free again. Listed in Change history."
      : "Nothing had changed, so nothing was saved.",
  });
}
