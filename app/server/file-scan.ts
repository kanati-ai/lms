/**
 * Scanning uploaded files for viruses (ASVS 12.4.2), behind a small adapter so any scanning service can be used.
 * The hosting chooses it: FILE_SCAN=cloudmersive with FILE_SCAN_KEY uses Cloudmersive's virus scan service; left
 * out, no scanner is set and uploads are kept as before (each is still checked for what it really is). Once a
 * scanner is set, an upload is kept only when the scanner says it is clean: a file it finds a virus in is refused,
 * and so is one it could not check (the scanner was unreachable or answered something else), so nothing unchecked
 * slips through while the service is down.
 */

import { logWarning } from "~/server/log";

export type ScanVerdict =
  | { kind: "clean" }
  | { kind: "infected"; names: string[] }
  | { kind: "unchecked"; why: string }
  | { kind: "off" };

export type FileScanner = (file: { bytes: Uint8Array; name: string }) => Promise<ScanVerdict>;

/** No scanner: the hosting has not chosen one. */
export const noScanner: FileScanner = async () => ({ kind: "off" });

export const CLOUDMERSIVE_URL = "https://api.cloudmersive.com/virus/scan/file";

/**
 * Cloudmersive's virus scan service: the file is posted as a form with the key in the Apikey header, and the answer
 * says CleanResult true or false, with FoundViruses. 30 seconds at most; no redirects followed.
 */
export function cloudmersiveScanner(
  key: string,
  fetcher: typeof fetch = fetch,
  url = CLOUDMERSIVE_URL,
): FileScanner {
  return async ({ bytes, name }) => {
    const form = new FormData();
    form.set(
      "inputFile",
      new Blob([bytes.slice()]),
      name.replace(/[^\w .()-]+/g, "_").slice(0, 100) || "upload",
    );
    try {
      const res = await fetcher(url, {
        method: "POST",
        headers: { Apikey: key },
        body: form,
        redirect: "manual",
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) return { kind: "unchecked", why: `The scanning service answered ${res.status}.` };
      const body = (await res.json()) as { CleanResult?: unknown; FoundViruses?: unknown };
      if (body.CleanResult === true) return { kind: "clean" };
      if (body.CleanResult === false) {
        const found = Array.isArray(body.FoundViruses) ? body.FoundViruses : [];
        const names = found
          .map((v) => (typeof v === "object" && v && "VirusName" in v ? String(v.VirusName) : ""))
          .filter(Boolean)
          .slice(0, 5);
        return { kind: "infected", names };
      }
      return { kind: "unchecked", why: "The scanning service's answer could not be read." };
    } catch {
      return { kind: "unchecked", why: "The scanning service could not be reached." };
    }
  };
}

/** The scanner the hosting chose (FILE_SCAN, FILE_SCAN_KEY), or a reason the setting can't be used. */
export function scannerFrom(env: Record<string, string | undefined>): FileScanner | string {
  const which = (env.FILE_SCAN ?? "").trim().toLowerCase();
  if (which === "" || which === "off") return noScanner;
  if (which === "cloudmersive") {
    const key = env.FILE_SCAN_KEY?.trim();
    if (!key) return "FILE_SCAN=cloudmersive needs FILE_SCAN_KEY, the service's key.";
    return cloudmersiveScanner(key);
  }
  return `FILE_SCAN must be "cloudmersive" or "off", not "${which.slice(0, 20)}".`;
}

/** Why an upload is refused after scanning, or null when it may be kept. */
export async function scanProblem(
  scanner: FileScanner | undefined,
  file: { bytes: Uint8Array; name: string },
): Promise<string | null> {
  const verdict = await (scanner ?? noScanner)(file);
  if (verdict.kind === "clean" || verdict.kind === "off") return null;
  if (verdict.kind === "infected") {
    logWarning("upload.infected", { names: verdict.names });
    return "That file contains a virus, so it was not kept.";
  }
  logWarning("upload.unchecked", { why: verdict.why });
  return "That file couldn't be checked for viruses just now, so it was not kept. Try again in a few minutes.";
}
