import { data } from "react-router";
import { packageStepShape } from "~/config/request-shapes";
import { PACKAGE_LIMITS } from "~/config/scorm-package";
import { requireStaff } from "~/server/admin.server";
import { getCourse } from "~/server/courses.server";
import { scanProblem } from "~/server/file-scan";
import { jsonInput } from "~/server/json-input";
import { logError } from "~/server/log";
import { runPackageChecks } from "~/server/package-checks/packages.server";
import { readWithin } from "~/server/request-body";
import { finishPackageUpload, receivePackageFiles, startPackageUpload } from "~/server/scorm.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-scorm";

const json = (body: object, status = 200) => Response.json(body, { status });

/**
 * Receives a SCORM package in three steps (decision 0008): the manifest and list of files ("start"),
 * the files in batches ("files"), then "finish", which accepts the package once every file has arrived.
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  if (!services.content)
    return json(
      {
        ok: false,
        message:
          "SCORM packages need the site's separate content address to be set up (CONTENT_URL). Ask whoever runs the site.",
      },
      503,
    );
  const course = await getCourse(services.db, params.courseId);
  if (!course) return json({ ok: false, message: "This course no longer exists." }, 404);
  if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const form = await readWithin(request, PACKAGE_LIMITS.fileBytes + 1024 * 1024, (r) => r.formData());
    if (!form) return json({ ok: false, message: "That part of the package is too large to send." }, 413);
    const packageId = String(form.get("packageId") ?? "");
    const paths = form.getAll("path").map(String);
    const blobs = form.getAll("file");
    if (paths.length !== blobs.length || paths.length === 0 || blobs.some((b) => !(b instanceof Blob)))
      return json({ ok: false, message: "Part of the package could not be read. Try again." }, 400);
    const files = await Promise.all(
      paths.map(async (path, i) => ({ path, bytes: new Uint8Array(await (blobs[i] as Blob).arrayBuffer()) })),
    );
    // Each file of the package is scanned for viruses when the hosting has chosen a scanner (ASVS 12.4.2).
    for (const f of files) {
      const infected = await scanProblem(services.fileScan, { bytes: f.bytes, name: f.path });
      if (infected) return json({ ok: false, message: `${f.path}: ${infected}` }, 422);
    }
    const r = await receivePackageFiles(services.db, services.storage, course.id, packageId, files);
    return json(r, r.ok ? 200 : 400);
  }

  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, packageStepShape, 3 * 1024 * 1024);
  if (!input.ok)
    return input.status === 413
      ? json({ ok: false, message: "The package's file list is too large." }, 413)
      : json({ ok: false, message: "The upload could not be read. Try again." }, input.status);
  const body = input.data;
  if (body.step === "start") {
    const r = await startPackageUpload(services.db, actor, course.id, {
      fileName: body.fileName,
      manifest: body.manifest,
      files: body.files,
    });
    return json(r, r.ok ? 200 : 400);
  }
  if (body.step === "finish") {
    const r = await finishPackageUpload(services.db, actor, course.id, body.packageId, course.title);
    if (!r.ok) return json(r, 400);
    const { pkg } = r;
    // The package's checks (docs/features/package-checks.md): kept with the package, shown on the course.
    const checks = await runPackageChecks(services.db, services.storage, pkg.id).catch((e) => {
      logError("package.checks", e);
      return null;
    });
    return json({
      ok: true,
      checks: checks ? { failed: checks.findings.length } : null,
      package: {
        id: pkg.id,
        title: pkg.title,
        version: pkg.version,
        fileName: pkg.fileName,
        files: pkg.fileCount,
      },
    });
  }
  return json({ ok: false, message: "Unknown step." }, 400);
}
