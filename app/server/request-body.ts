/**
 * Reading a request's body with a size limit that counts the bytes as they arrive (security review M7). The
 * Content-Length header is only what the sender claims, and a body sent in chunks has none, so it is used only to
 * refuse a too-large body before reading any of it. Nothing is copied: the body flows through a counter that stops
 * it once it passes the limit, so this works the same on Cloudflare and on a Node.js server.
 */

/** Gives `read` the request with its body limited to `max` bytes. Undefined when the body is larger than that. */
export async function readWithin<T>(
  request: Request,
  max: number,
  read: (limited: Request) => Promise<T>,
): Promise<T | undefined> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > max) return undefined;
  if (!request.body) return read(request);
  let seen = 0;
  let over = false;
  const counted = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > max) {
          over = true;
          controller.error(new RangeError("The request is larger than allowed."));
        } else controller.enqueue(chunk);
      },
    }),
  );
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const limited = new Request(request.url, {
    method: request.method,
    headers,
    body: counted,
    // Needed by Node.js for a streamed body; Cloudflare ignores it.
    duplex: "half",
  } as RequestInit);
  try {
    return await read(limited);
  } catch (error) {
    if (over) return undefined;
    throw error;
  }
}

/** The body as text, or undefined when it is larger than `max` bytes (it is then not read whole). */
export const textWithin = (request: Request, max: number) => readWithin(request, max, (r) => r.text());
