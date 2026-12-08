import { data } from "react-router";
import { auditEvents, courseFiles } from "~/db/schema";
import { requireStaff } from "~/server/admin.server";
import { detectCourseFile, notThatKind, UPLOAD_KINDS } from "~/server/courses.server";
import { scanProblem } from "~/server/file-scan";
import { getBank } from "~/server/questions.server";
import { readWithin } from "~/server/request-body";
import { servicesContext } from "~/server/services";
import { quotaProblem } from "~/server/upload-quota";
import type { Route } from "./+types/bank-upload";

/** Receives an image for a question, checks what it really is, and stores it with the course files. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  const bank = await getBank(services.db, params.bankId);
  if (!bank)
    return Response.json({ ok: false, message: "This question bank no longer exists." }, { status: 404 });
  const form = await readWithin(request, UPLOAD_KINDS.image.max + 64 * 1024, (r) => r.formData());
  if (!form) return Response.json({ ok: false, message: "That file is too large." }, { status: 413 });
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0)
    return Response.json({ ok: false, message: "Choose an image to upload." }, { status: 400 });
  if (file.size > UPLOAD_KINDS.image.max)
    return Response.json(
      { ok: false, message: `That file is too large. Upload ${UPLOAD_KINDS.image.label}.` },
      { status: 413 },
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectCourseFile("image", bytes);
  if (!type) return Response.json({ ok: false, message: notThatKind("image") }, { status: 400 });
  // Within the person's and the site's upload quota (ASVS 12.1.3), before anything is stored.
  const over = await quotaProblem(services.db, actor.id, { bytes: file.size, files: 1 });
  if (over) return Response.json({ ok: false, message: over }, { status: 413 });
  // Scanned for viruses when the hosting has chosen a scanner (ASVS 12.4.2, app/server/file-scan.ts).
  const infected = await scanProblem(services.fileScan, { bytes, name: file.name });
  if (infected) return Response.json({ ok: false, message: infected }, { status: 422 });
  const key = `course/${crypto.randomUUID()}.${type.extension}`;
  await services.storage.put(key, bytes, type.contentType);
  const name = file.name.replace(/[^\w .()-]+/g, "_").slice(0, 200) || `image.${type.extension}`;
  await services.db.insert(courseFiles).values({
    key,
    kind: "image",
    name,
    size: file.size,
    contentType: type.contentType,
    uploadedBy: actor.id,
  });
  await services.db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "question.upload",
    target: bank.title,
    details: { bankId: bank.id, key, name },
  });
  return Response.json({ ok: true, key, name });
}
