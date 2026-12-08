import { inflateSync } from "node:zlib";

/** The words a PDF draws, read back from its pages (pdf-lib writes them as hex strings, possibly compressed). */
export function pdfWords(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf);
  const streams: string[] = [];
  const text = raw.toString("latin1");
  for (const m of text.matchAll(/stream\r?\n/g)) {
    const start = (m.index ?? 0) + m[0].length;
    const end = text.indexOf("endstream", start);
    const body = raw.subarray(start, end);
    try {
      streams.push(inflateSync(body).toString("latin1"));
    } catch {
      streams.push(body.toString("latin1"));
    }
  }
  return streams
    .join("\n")
    .split(/<([0-9A-Fa-f]+)> Tj/)
    .filter((_, i) => i % 2 === 1)
    .map((h) => Buffer.from(h, "hex").toString("latin1"))
    .join(" | ");
}
