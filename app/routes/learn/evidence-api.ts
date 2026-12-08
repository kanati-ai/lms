import { data } from "react-router";
import {
  EVIDENCE,
  myEvidence,
  readEvidenceFiles,
  removeEvidenceFile,
  saveEvidence,
} from "~/server/evidence.server";
import { readWithin } from "~/server/request-body";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/evidence-api";

/**
 * A learner's evidence for one evidence task (decision 0077): read it, add files and a note, hand it in, or remove a
 * file before handing it in. Only the learner on the course reaches their own; everything is checked on the server.
 */

/** The most a hand-in may send: its files at their largest, and the note. */
const MAX_BODY = EVIDENCE.perHandIn * EVIDENCE.fileBytes + 64 * 1024;

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const r = await myEvidence(services.db, user.id, params.courseId, params.itemId);
  if (!r.ok) return Response.json({ ok: false, message: r.message }, { status: 404 });
  return Response.json({ ok: true, state: r.state });
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  if (readOnly(user))
    return Response.json(
      { ok: false, message: "Nothing can be changed while viewing as someone." },
      { status: 403 },
    );
  const form = await readWithin(request, MAX_BODY, (r) => r.formData()).catch(() => undefined);
  if (!form)
    return Response.json(
      { ok: false, message: `Each file can be up to ${EVIDENCE.fileBytes / 1024 / 1024} MB.` },
      { status: 413 },
    );
  const intent = String(form.get("intent") ?? "");
  if (intent === "remove") {
    const r = await removeEvidenceFile(
      services,
      user.id,
      params.courseId,
      params.itemId,
      String(form.get("fileId") ?? ""),
    );
    return Response.json(r, { status: r.ok ? 200 : 400 });
  }
  if (intent !== "save" && intent !== "hand-in")
    return Response.json({ ok: false, message: "That is not recognised." }, { status: 400 });
  const files = await readEvidenceFiles(form);
  if (!files.ok) return Response.json(files, { status: 400 });
  const r = await saveEvidence(services, user, params.courseId, params.itemId, {
    note: String(form.get("note") ?? ""),
    files: files.files,
    handIn: intent === "hand-in",
  });
  return Response.json(r, { status: r.ok ? 200 : 400 });
}
