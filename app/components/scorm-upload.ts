import { readPackage } from "~/config/scorm-package";
import { unzipSync } from "~/lib/outside/zip";

/**
 * Uploads a SCORM package from the editor (decision 0008). The browser unpacks the .zip and checks it, so
 * a package that cannot run is refused before anything is sent; then the server checks the manifest
 * again, receives the files in batches and accepts the package once all have arrived.
 */

export type UploadedPackage = {
  id: string;
  title: string;
  version: "1.2" | "2004";
  fileName: string;
  files: number;
};
export type PackageUploadResult = { ok: true; pkg: UploadedPackage } | { ok: false; message: string };

const BATCH_BYTES = 8 * 1024 * 1024;
const BATCH_FILES = 100;
const PARALLEL = 3;

/**
 * Unpacks the .zip on the page's own thread. The unzipper's other way hands any file of 512 kB or more to a
 * background worker started from a blob, which the site's content security policy refuses (script-src 'self'), and
 * the upload of a real exported package then hung on "Opening…" for ever (test V28). Unpacking here keeps the
 * policy as it is. The page is given a moment first, so the "Opening" line is on the screen while it works.
 */
async function unpack(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  await new Promise((shown) => setTimeout(shown, 30));
  return unzipSync(bytes);
}

async function post(url: string, body: BodyInit, json: boolean) {
  try {
    const res = await fetch(url, {
      method: "POST",
      body,
      headers: json ? { "Content-Type": "application/json" } : undefined,
    });
    return (await res.json()) as { ok: boolean; message?: string; [k: string]: unknown };
  } catch {
    return { ok: false, message: "The upload did not reach the server. Check the connection and try again." };
  }
}

export async function uploadPackage(
  courseId: string,
  file: File,
  progress: (text: string) => void,
): Promise<PackageUploadResult> {
  if (!file.name.toLowerCase().endsWith(".zip"))
    return { ok: false, message: "Choose the .zip file the authoring tool exported." };
  progress(`Opening ${file.name}…`);
  let entries: Record<string, Uint8Array>;
  try {
    entries = await unpack(new Uint8Array(await file.arrayBuffer()));
  } catch {
    return {
      ok: false,
      message: "This .zip is damaged or is not a .zip file. Export the package again and retry.",
    };
  }
  const read = readPackage(entries);
  if (!read.ok) return { ok: false, message: read.reason };
  const { pkg } = read;
  const url = `/admin/courses/${courseId}/scorm`;
  const list = [...pkg.files.entries()].map(([path, bytes]) => ({ path, size: bytes.length }));
  const start = await post(
    url,
    JSON.stringify({ step: "start", fileName: file.name, manifest: pkg.manifest, files: list }),
    true,
  );
  if (!start.ok) return { ok: false, message: start.message ?? "The package could not be accepted." };
  const packageId = String(start.id);

  // Batches of files, sent a few at a time.
  const batches: [string, Uint8Array][][] = [];
  let current: [string, Uint8Array][] = [];
  let size = 0;
  for (const entry of pkg.files.entries()) {
    if (current.length && (size + entry[1].length > BATCH_BYTES || current.length >= BATCH_FILES)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(entry);
    size += entry[1].length;
  }
  if (current.length) batches.push(current);
  let sent = 0;
  let failure = "";
  const queue = [...batches];
  const worker = async () => {
    for (let batch = queue.shift(); batch && !failure; batch = queue.shift()) {
      const body = new FormData();
      body.set("packageId", packageId);
      for (const [path, bytes] of batch) {
        body.append("path", path);
        body.append("file", new Blob([bytes as BlobPart]), path.split("/").pop() ?? "file");
      }
      const r = await post(url, body, false);
      if (!r.ok) failure = r.message ?? "Part of the package could not be uploaded.";
      sent += batch.length;
      progress(`Uploading ${file.name}: ${Math.min(sent, pkg.files.size)} of ${pkg.files.size} files`);
    }
  };
  progress(`Uploading ${file.name}: 0 of ${pkg.files.size} files`);
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (failure) return { ok: false, message: failure };
  const done = await post(url, JSON.stringify({ step: "finish", packageId }), true);
  if (!done.ok) return { ok: false, message: done.message ?? "The package could not be finished." };
  return { ok: true, pkg: done.package as UploadedPackage };
}
