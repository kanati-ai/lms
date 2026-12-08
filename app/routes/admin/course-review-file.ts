import { requireCourseFileAccess } from "~/server/admin.server";
import { attachment } from "~/server/download-name";
import { attachmentFile } from "~/server/review-tools.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-review-file";

const RANGE = /^bytes=(\d+)-(\d*)$/;

/**
 * A file a reviewer attached to a review (decision 0057): for the course's builders and its reviewers only. A
 * picture or a spoken comment is shown in the page; anything else always downloads. Part-file requests are
 * answered, which audio players rely on.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireCourseFileAccess(services, request, params.courseId);
  const row = await attachmentFile(services.db, params.courseId, params.fileId);
  if (!row?.fileKey) return new Response("Not found", { status: 404 });
  const asked = RANGE.exec(request.headers.get("range") ?? "");
  const range = asked ? { start: Number(asked[1]), end: asked[2] ? Number(asked[2]) : undefined } : undefined;
  if (range && range.end !== undefined && range.end < range.start)
    return new Response("Range not satisfiable", { status: 416 });
  const stored = await services.storage.get(row.fileKey, range);
  if (!stored) return new Response("Not found", { status: 404 });
  const inline = row.kind === "picture" || row.kind === "recording";
  const headers: Record<string, string> = {
    "Content-Type": row.contentType ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Content-Disposition": inline
      ? "inline"
      : attachment(row.name, row.contentType ?? "application/octet-stream"),
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "private, no-store",
  };
  if (stored.range) {
    headers["Content-Range"] = `bytes ${stored.range.start}-${stored.range.end}/${stored.size}`;
    headers["Content-Length"] = String(stored.range.end - stored.range.start + 1);
    return new Response(stored.body, { status: 206, headers });
  }
  headers["Content-Length"] = String(stored.size);
  return new Response(stored.body, { headers });
}
