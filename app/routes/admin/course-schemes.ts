import { data } from "react-router";
import { saveProblem, withoutSaved, withSaved } from "~/config/course-schemes";
import { applyChange, loadSettings } from "~/config/store.server";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-schemes";

/**
 * Saving a colour scheme for every course, and removing one (decision 0089), from Course look: at once, through the
 * configuration model, so each is in Change history with undo. For people who can build courses. A course that uses
 * a scheme keeps its two colours, so nothing here changes a course.
 */

type Saved = { ok: boolean; message: string };

/** There is no page here. Who is asking is still checked first, as for every administration address. */
export async function loader({ request, context }: Route.LoaderArgs) {
  await requireStaff(context.get(servicesContext), request, "courses.manage");
  throw data("Page not found", { status: 404 });
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const current = (await loadSettings(services.db, services.siteName)).courseLooks;
  const name = String(form.get("name") ?? "")
    .trim()
    .slice(0, 80);
  if (intent === "remove") {
    if (!current.schemes.some((s) => s.name.toLowerCase() === name.toLowerCase()))
      return data<Saved>({ ok: true, message: "That scheme is no longer saved." });
    const r = await applyChange(
      services.db,
      actor,
      "courseLooks",
      { schemes: withoutSaved(current.schemes, name) },
      { siteName: services.siteName },
    );
    return r.ok
      ? data<Saved>({ ok: true, message: `${name} is removed. Courses that use it keep its colours.` })
      : data<Saved>({ ok: false, message: "The scheme could not be removed. Try again." }, { status: 400 });
  }
  if (intent !== "save") return data<Saved>({ ok: false, message: "Not allowed." }, { status: 400 });
  const scheme = { name, main: String(form.get("main") ?? ""), heading: String(form.get("heading") ?? "") };
  const problem = saveProblem(scheme, current.schemes);
  if (problem) return data<Saved>({ ok: false, message: problem }, { status: 400 });
  const replaced = current.schemes.some((s) => s.name.toLowerCase() === name.toLowerCase());
  const r = await applyChange(
    services.db,
    actor,
    "courseLooks",
    { schemes: withSaved(current.schemes, scheme) },
    { siteName: services.siteName },
  );
  if (!r.ok)
    return data<Saved>({ ok: false, message: Object.values(r.errors)[0] ?? "Not saved." }, { status: 400 });
  return data<Saved>({
    ok: true,
    message: replaced
      ? `${name} now has these colours, for every course that chooses it from now on.`
      : `${name} is saved. Every course can choose it in Course look.`,
  });
}
