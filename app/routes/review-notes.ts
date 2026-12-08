import { reviewNoteShape } from "~/config/request-shapes";
import { requireStaff } from "~/server/admin.server";
import { jsonInput, refusedJson } from "~/server/json-input";
import { limitKey, withinLimit } from "~/server/rate-limit.server";
import { addNote, deleteNote, editNote, listNotes } from "~/server/review-notes/notes.server";
import { reviewNotesFor } from "~/server/review-notes/switch";
import { type AppServices, servicesContext } from "~/server/services";
import type { Route } from "./+types/review-notes";

/**
 * Review notes on a test site (decision 65, docs/features/review-notes.md): the notes, as JSON, and adding, changing
 * and deleting one. While the hosting's switch is off, and for anyone but a signed-in administrator, the address
 * answers Page not found, exactly as an address the site has never had.
 */

const notFound = () =>
  new Response("Page not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** The administrator using Review notes, or Page not found for anyone and anything else. */
async function noteTaker(services: AppServices, request: Request) {
  if (!services.reviewNotes) throw notFound();
  let staff: Awaited<ReturnType<typeof requireStaff>>;
  try {
    staff = await requireStaff(services, request);
  } catch {
    throw notFound();
  }
  if (!reviewNotesFor(services, staff.user.role)) throw notFound();
  return staff.user;
}

/** At most 600 reads and changes an hour for each person: far more than stepping through a site needs. */
async function withinAllowance(services: AppServices, userId: string) {
  return withinLimit(services.db, await limitKey("review-notes", userId), 600, 3600);
}

const noStore = { "Cache-Control": "no-store" };

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await noteTaker(services, request);
  if (!(await withinAllowance(services, user.id)))
    return Response.json({ ok: false, message: "Too many requests. Try again later." }, { status: 429 });
  const asked = new URL(request.url).searchParams.get("status");
  const status = asked === "open" || asked === "done" ? asked : "all";
  return Response.json({ notes: await listNotes(services.db, user.id, status) }, { headers: noStore });
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await noteTaker(services, request);
  // A change sent from another website was refused before it got here (security review M2, app/server/security.ts),
  // and only JSON is read, which a page on another website cannot send here without the browser asking first.
  if (!(await withinAllowance(services, user.id)))
    return Response.json({ ok: false, message: "Too many requests. Try again later." }, { status: 429 });
  const input = await jsonInput(request, reviewNoteShape, 16_000);
  if (!input.ok) return refusedJson(input);
  const body = input.data;
  const result =
    body.intent === "add"
      ? await addNote(services.db, user.id, body)
      : body.intent === "edit"
        ? await editNote(services.db, user.id, body.id, body.text)
        : await deleteNote(services.db, user.id, body.id);
  if (!result.ok) return Response.json(result, { status: result.status });
  return Response.json(result, { headers: noStore });
}
