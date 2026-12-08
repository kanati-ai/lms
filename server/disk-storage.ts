import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { packageContentType } from "~/config/scorm-package";
import { assertValidKey, isPackageKey, type Storage } from "~/server/storage/types";

/** Files in a folder on this server's disk. For local development and single-server installs. */
export function createDiskStorage(folder: string): Storage {
  const root = resolve(folder);
  const pathFor = (key: string) => {
    assertValidKey(key);
    const path = resolve(join(root, key));
    if (!path.startsWith(`${root}/`)) throw new Error("Invalid storage key.");
    return path;
  };
  return {
    async put(key, bytes) {
      const path = pathFor(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: isPackageKey(key) ? "w" : "wx" });
    },
    async get(key, range) {
      const path = pathFor(key);
      try {
        const info = await stat(path);
        const end = range ? Math.min(range.end ?? info.size - 1, info.size - 1) : info.size - 1;
        const start = range ? range.start : 0;
        const stream = createReadStream(path, { start, end });
        return {
          body: Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>,
          size: info.size,
          contentType: packageContentType(key),
          ...(range ? { range: { start, end } } : {}),
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(key) {
      await rm(pathFor(key), { force: true });
    },
  };
}
