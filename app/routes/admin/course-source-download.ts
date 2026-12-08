import { requireCourseFileAccess } from "~/server/admin.server";
import { attachment } from "~/server/download-name";
import { sourceFile } from "~/server/reviews.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-source-download";

/** Downloads a course source: always as an attachment, for course builders and reviewers only. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireCourseFileAccess(services, request, params.courseId);
  const v = Number(new URL(request.url).searchParams.get("version") ?? 0) || undefined;
  const file = await sourceFile(services.db, params.courseId, params.sourceId, v);
  if (!file) return new Response("Not found", { status: 404 });
  const stored = await services.storage.get(file.fileKey);
  if (!stored) return new Response("Not found", { status: 404 });
  return new Response(stored.body, {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(stored.size),
      "Content-Disposition": attachment(file.fileName, file.contentType),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
