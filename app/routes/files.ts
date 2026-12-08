import { courseFileName } from "~/server/courses.server";
import { attachment } from "~/server/download-name";
import { refusedAsNotFound } from "~/server/security-alerts.server";
import { servicesContext } from "~/server/services";
import { getUser } from "~/server/session.server";
import { isValidKey } from "~/server/storage/types";
import type { Route } from "./+types/files";

const RANGE = /^bytes=(\d+)-(\d*)$/;

/**
 * Serves stored files from the site's own address: logos to anyone, course files only to people who are
 * signed in, package and source files to nobody. Supports part-file requests, which video players on phones rely on.
 */
export async function loader({ params, request, context }: Route.LoaderArgs) {
  const key = params["*"] ?? "";
  if (!isValidKey(key)) return new Response("Not found", { status: 404 });
  // Files inside course packages and the sources behind a course are never served here: packages run from the
  // content address (decision 0008) and sources download through the course builder, each checking who is asking.
  // Here anyone could fetch them by name (security review S7).
  // Nor are add-ons' own files: an add-on reads its files through its own code (docs/add-ons/interface.md).
  // Nor are published add-ons: they have their own address, served only where switched on. Nor are what reviewers
  // attach to a review: they are reached through the review, which checks who is asking (decision 0057). Nor is a
  // learner's evidence: it is reached through the evidence's own address, which checks who is asking (decision 0077).
  if (
    key.startsWith("scorm/") ||
    key.startsWith("sources/") ||
    key.startsWith("review/") ||
    key.startsWith("evidence/") ||
    key.startsWith("addons/") ||
    key.startsWith("published-addons/")
  )
    return new Response("Not found", { status: 404 });
  const services = context.get(servicesContext);
  const course = key.startsWith("course/");
  if (course) {
    // A course file asked for by someone not signed in: answered as not found, and recorded (ASVS 7.2.2).
    if (!(await getUser(services, request)))
      return refusedAsNotFound(services, request, "a course file, not signed in");
  }
  const asked = RANGE.exec(request.headers.get("range") ?? "");
  const range = asked ? { start: Number(asked[1]), end: asked[2] ? Number(asked[2]) : undefined } : undefined;
  if (range && range.end !== undefined && range.end < range.start)
    return new Response("Range not satisfiable", { status: 416 });
  const file = await services.storage.get(key, range);
  if (!file) return new Response("Not found", { status: 404 });
  if (range && range.start >= file.size) {
    await file.body.cancel();
    return new Response("Range not satisfiable", {
      status: 416,
      headers: { "Content-Range": `bytes */${file.size}` },
    });
  }
  const pdf = key.endsWith(".pdf");
  const url = new URL(request.url);
  let disposition = "inline";
  if (course && url.searchParams.has("download")) {
    const name = (await courseFileName(services.db, key)) ?? key.split("/").pop() ?? "file";
    disposition = attachment(name, file.contentType);
  }
  const headers: Record<string, string> = {
    "Content-Type": file.contentType,
    "Accept-Ranges": "bytes",
    // Each upload gets a new name, so a file never changes and can be cached for a year.
    "Cache-Control": course ? "private, max-age=31536000, immutable" : "public, max-age=31536000, immutable",
    "Content-Disposition": disposition,
    // PDFs need the browser's own viewer, which a sandbox blocks; they still run no scripts of ours.
    "Content-Security-Policy": pdf
      ? "default-src 'none'; frame-ancestors 'self'"
      : "default-src 'none'; sandbox",
    // X-Content-Type-Options: nosniff is added to every response by the site's security headers.
  };
  if (pdf) headers["X-Frame-Options"] = "SAMEORIGIN";
  if (file.range) {
    headers["Content-Range"] = `bytes ${file.range.start}-${file.range.end}/${file.size}`;
    headers["Content-Length"] = String(file.range.end - file.range.start + 1);
    return new Response(file.body, { status: 206, headers });
  }
  headers["Content-Length"] = String(file.size);
  return new Response(file.body, { headers });
}
