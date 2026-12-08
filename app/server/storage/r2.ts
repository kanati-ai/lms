import { assertValidKey, type Storage } from "./types";

/** Minimal shape of a Cloudflare R2 bucket binding. */
export interface R2BucketLike {
  put(key: string, value: Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  get(
    key: string,
    options?: { range?: { offset: number; length?: number } },
  ): Promise<{
    body: ReadableStream<Uint8Array>;
    size: number;
    httpMetadata?: { contentType?: string };
  } | null>;
  delete(key: string): Promise<void>;
}

export function createR2Storage(bucket: R2BucketLike): Storage {
  return {
    async put(key, bytes, contentType) {
      assertValidKey(key);
      await bucket.put(key, bytes, { httpMetadata: { contentType } });
    },
    async get(key, range) {
      assertValidKey(key);
      const object = await bucket.get(
        key,
        range
          ? {
              range: {
                offset: range.start,
                length: range.end === undefined ? undefined : range.end - range.start + 1,
              },
            }
          : undefined,
      );
      if (!object) return null;
      const end = range ? Math.min(range.end ?? object.size - 1, object.size - 1) : undefined;
      return {
        body: object.body,
        size: object.size,
        contentType: object.httpMetadata?.contentType ?? "application/octet-stream",
        ...(range && end !== undefined ? { range: { start: range.start, end } } : {}),
      };
    },
    async delete(key) {
      assertValidKey(key);
      await bucket.delete(key);
    },
  };
}
