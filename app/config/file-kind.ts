/**
 * What an uploaded file really is, from its first bytes (and, for office files, its name): never from the name or the
 * type the browser claims alone. Shared by the server, which decides, and the browser, which says at once when a file
 * chosen will not be taken (docs/features/course-view.md, section 13).
 */

export const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  ppt: "application/vnd.ms-powerpoint",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  txt: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
};

/** How many of a file's first bytes the check reads. */
export const HEAD_BYTES = 4096;

/** What a file really is, from its contents (and, for office files, its name). Null if it is none of the known kinds. */
export function detectSource(
  name: string,
  bytes: Uint8Array,
): { extension: string; contentType: string } | null {
  const ext = (name.split(".").pop() ?? "").toLowerCase().replace("jpeg", "jpg");
  const b = (i: number) => bytes[i] ?? -1;
  const starts = (...sig: number[]) => sig.every((v, i) => b(i) === v);
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  let found: string | null = null;
  if (ascii(0, 5) === "%PDF-") found = "pdf";
  else if (starts(0x89, 0x50, 0x4e, 0x47)) found = "png";
  else if (starts(0xff, 0xd8, 0xff)) found = "jpg";
  else if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") found = "webp";
  else if (ascii(0, 4) === "GIF8") found = "gif";
  else if (ascii(4, 8) === "ftyp") found = "mp4";
  else if (starts(0x1a, 0x45, 0xdf, 0xa3)) found = "webm";
  else if (starts(0x50, 0x4b, 0x03, 0x04) && ["docx", "pptx", "xlsx"].includes(ext)) found = ext;
  else if (starts(0xd0, 0xcf, 0x11, 0xe0) && ["doc", "ppt", "xls"].includes(ext)) found = ext;
  else if (["csv", "txt", "md"].includes(ext)) {
    const head = bytes.slice(0, HEAD_BYTES);
    const text = !head.includes(0) && !/<(html|script|svg)/i.test(new TextDecoder().decode(head));
    if (text) found = ext === "csv" ? "csv" : "txt";
  }
  return found ? { extension: found, contentType: FILE_TYPES[found] as string } : null;
}
