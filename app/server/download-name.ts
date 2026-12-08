/**
 * The name and ending of every file the site hands over as a download (ASVS 12.3.4, 14.4.2). A name that came from
 * someone (an uploaded file's, a report's) is cut down to letters, digits, spaces and . _ ( ) -, and its ending is
 * always one that matches what the file really is, so a download can never arrive as a program or a web page under
 * the site's name (a reflected file download). Answers from the site's interfaces say they are a download of JSON.
 */

/** The ending each type a download may be is given. A type not listed gets ".bin". */
const ENDINGS: Record<string, string[]> = {
  "application/json": ["json"],
  "text/csv": ["csv"],
  "text/plain": ["txt", "vtt", "srt"],
  "text/vtt": ["vtt"],
  "application/pdf": ["pdf"],
  "text/calendar": ["ics"],
  "application/xml": ["xml"],
  "application/samlmetadata+xml": ["xml"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "video/mp4": ["mp4"],
  "video/webm": ["webm"],
  "audio/webm": ["webm"],
  "audio/mpeg": ["mp3"],
  "audio/mp4": ["m4a"],
  "application/zip": ["zip"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ["pptx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/msword": ["doc"],
  "application/vnd.ms-powerpoint": ["ppt"],
  "application/vnd.ms-excel": ["xls"],
};

/** A safe file name for a download of this type: the given name, cleaned, with an ending matching the type. */
export function downloadName(name: string, contentType: string): string {
  const type = (contentType.split(";")[0] ?? "").trim().toLowerCase();
  const endings = ENDINGS[type] ?? ["bin"];
  const cleaned = name
    .normalize("NFKC")
    .replace(/[^\w .()-]+/g, "_")
    .replace(/^[.\s_-]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 150);
  const dot = cleaned.lastIndexOf(".");
  const ending = dot > 0 ? cleaned.slice(dot + 1).toLowerCase() : "";
  const stem = (dot > 0 ? cleaned.slice(0, dot) : cleaned) || "download";
  return endings.includes(ending) ? `${stem}.${ending}` : `${cleaned || "download"}.${endings[0]}`;
}

/** The Content-Disposition header for a download of this type under this name. */
export function attachment(name: string, contentType: string): string {
  const safe = downloadName(name, contentType);
  return `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

/** Addresses whose answers are an interface's (for programs), not pages: each is marked as a download of JSON. */
export const API_PATHS = [/^\/api\//, /^\/xapi(\/|$)/, /^\/mcp$/, /^\/health$/, /^\/\.well-known\//];

/** The header an interface's JSON answer carries, so a browser never shows it as a page (ASVS 14.4.2). */
export const API_DISPOSITION = 'attachment; filename="api.json"';
