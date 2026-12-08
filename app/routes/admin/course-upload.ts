import { data } from "react-router";
import { ICON_SVG_BYTES, iconArtFromSvg } from "~/config/icon-upload";
import { requireStaff } from "~/server/admin.server";
import {
  detectCourseFile,
  getCourse,
  notThatKind,
  recordUpload,
  UPLOAD_KINDS,
  type UploadKind,
} from "~/server/courses.server";
import { scanProblem } from "~/server/file-scan";
import { checkBackground, checkCourseIcon, checkCourseLogo, checkCoursePicture } from "~/server/images";
import { readWithin } from "~/server/request-body";
import { servicesContext } from "~/server/services";
import { quotaProblem } from "~/server/upload-quota";
import type { Route } from "./+types/course-upload";

/** Whether a file's first characters are those of an SVG picture (an XML declaration, a comment or <svg). */
function looksLikeSvg(bytes: Uint8Array): boolean {
  const start = new TextDecoder()
    .decode(bytes.slice(0, 1024))
    .replace(/^\uFEFF/, "")
    .trimStart();
  return (
    /^(<\?xml\b|<!--|<svg\b)/i.test(start) && /<svg\b/i.test(new TextDecoder().decode(bytes.slice(0, 4096)))
  );
}

/** Receives one file for a course (image, video, captions or PDF), checks what it really is, and stores it. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  const course = await getCourse(services.db, params.courseId);
  if (!course) return Response.json({ ok: false, message: "This course no longer exists." }, { status: 404 });
  const form = await readWithin(request, UPLOAD_KINDS.video.max + 64 * 1024, (r) => r.formData());
  if (!form) return Response.json({ ok: false, message: "That file is too large." }, { status: 413 });
  const kind = String(form.get("kind") ?? "") as UploadKind;
  const file = form.get("file");
  if (!(kind in UPLOAD_KINDS) || !(file instanceof File))
    return Response.json({ ok: false, message: "Choose a file to upload." }, { status: 400 });
  const rule = UPLOAD_KINDS[kind];
  if (file.size === 0) return Response.json({ ok: false, message: "That file is empty." }, { status: 400 });
  if (file.size > rule.max)
    return Response.json(
      { ok: false, message: `That file is too large. Upload ${rule.label}.` },
      { status: 413 },
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  // An SVG icon (decision 0078) is never stored as a file: the server takes only the allowed shapes from it, in the
  // icon's one colour, and sends them back to be saved with the course like any other icon's picture.
  if (kind === "icon" && !checkCourseIcon(bytes).ok && looksLikeSvg(bytes)) {
    if (bytes.length > ICON_SVG_BYTES)
      return Response.json(
        { ok: false, message: "The SVG file must be 200 KB or smaller." },
        { status: 413 },
      );
    const made = iconArtFromSvg(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
    return made.ok
      ? Response.json({ ok: true, art: made.art })
      : Response.json({ ok: false, message: made.message }, { status: 400 });
  }
  if (kind === "icon") {
    const check = checkCourseIcon(bytes);
    if (!check.ok) return Response.json({ ok: false, message: check.message }, { status: 400 });
  }
  // The course's own picture keeps to the size its box asks for (app/config/picture-rules.ts).
  if (kind === "image" && form.get("use") === "cover") {
    const check = checkCoursePicture(bytes);
    if (!check.ok) return Response.json({ ok: false, message: check.message }, { status: 400 });
  }
  // The course's logo keeps to its own rule: a PNG or JPEG, as its certificate can carry (decision 0089).
  if (kind === "image" && form.get("use") === "logo") {
    const check = checkCourseLogo(bytes);
    if (!check.ok) return Response.json({ ok: false, message: check.message }, { status: 400 });
  }
  // A background picture keeps to the rule for one (a landscape picture at least 1,200 pixels across).
  if (kind === "image" && form.get("use") === "background") {
    const check = checkBackground(bytes);
    if (!check.ok) return Response.json({ ok: false, message: check.message }, { status: 400 });
  }
  const type = detectCourseFile(kind, bytes);
  if (!type) return Response.json({ ok: false, message: notThatKind(kind) }, { status: 400 });
  // Within the person's and the site's upload quota (ASVS 12.1.3), before anything is stored.
  const over = await quotaProblem(services.db, actor.id, { bytes: file.size, files: 1 });
  if (over) return Response.json({ ok: false, message: over }, { status: 413 });
  // Scanned for viruses when the hosting has chosen a scanner (ASVS 12.4.2, app/server/file-scan.ts).
  const infected = await scanProblem(services.fileScan, { bytes, name: file.name });
  if (infected) return Response.json({ ok: false, message: infected }, { status: 422 });
  const key = `course/${crypto.randomUUID()}.${type.extension}`;
  await services.storage.put(key, bytes, type.contentType);
  const name = file.name.replace(/[^\w .()-]+/g, "_").slice(0, 200) || `file.${type.extension}`;
  await recordUpload(
    services.db,
    actor,
    course.id,
    { key, kind, name, size: file.size, contentType: type.contentType },
    course.title,
  );
  return Response.json({ ok: true, key, name });
}
