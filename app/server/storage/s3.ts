import { AwsClient } from "aws4fetch";
import { assertValidKey, type Storage } from "./types";

export interface S3Config {
  /** e.g. https://s3.eu-west-2.amazonaws.com or https://<account>.r2.cloudflarestorage.com */
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Any S3-compatible service: Amazon S3, MinIO, Cloudflare R2's S3 interface. Path-style addressing. */
export function createS3Storage(config: S3Config): Storage {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: "s3",
  });
  // Each part of the key is encoded, as files inside packages may have spaces and other characters in their names.
  const url = (key: string) =>
    `${config.endpoint.replace(/\/$/, "")}/${config.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return {
    async put(key, bytes, contentType) {
      assertValidKey(key);
      const res = await client.fetch(url(key), {
        method: "PUT",
        body: bytes as unknown as ArrayBuffer,
        headers: { "Content-Type": contentType },
      });
      if (!res.ok) throw new Error(`Storage refused the file (${res.status}).`);
    },
    async get(key, range) {
      assertValidKey(key);
      const res = await client.fetch(url(key), {
        headers: range ? { Range: `bytes=${range.start}-${range.end ?? ""}` } : {},
      });
      if (res.status === 404) return null;
      if (!res.ok || !res.body) throw new Error(`Storage could not read the file (${res.status}).`);
      const contentType = res.headers.get("content-type") ?? "application/octet-stream";
      const part = /bytes (\d+)-(\d+)\/(\d+)/.exec(res.headers.get("content-range") ?? "");
      if (res.status === 206 && part)
        return {
          body: res.body,
          contentType,
          size: Number(part[3]),
          range: { start: Number(part[1]), end: Number(part[2]) },
        };
      return { body: res.body, contentType, size: Number(res.headers.get("content-length") ?? 0) };
    },
    async delete(key) {
      assertValidKey(key);
      const res = await client.fetch(url(key), { method: "DELETE" });
      if (!res.ok && res.status !== 404)
        throw new Error(`Storage could not delete the file (${res.status}).`);
    },
  };
}
