import type { z } from "zod";
import { readWithin } from "~/server/request-body";
import { mediaType } from "~/server/request-checks";

/**
 * Reading a JSON request body (ASVS 5.1.3, 13.2.2): the declared type must be JSON, the body no larger than the
 * address takes, and what it holds must match the address's schema, which names every field, its type and its
 * length, and refuses any field it does not name. Nothing reaches the address's own code until all of that holds.
 */

export type JsonInput<T> = { ok: true; data: T } | { ok: false; status: 400 | 413 | 415; message: string };

export async function jsonInput<S extends z.ZodType>(
  request: Request,
  schema: S,
  maxBytes: number,
): Promise<JsonInput<z.infer<S>>> {
  if (mediaType(request) !== "application/json")
    return { ok: false, status: 415, message: "Send this as JSON (Content-Type: application/json)." };
  let raw: unknown;
  try {
    const text = await readWithin(request, maxBytes, (r) => r.text());
    if (text === undefined)
      return { ok: false, status: 413, message: "That is more than this address takes." };
    raw = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, message: "That could not be read: it is not JSON." };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
    return { ok: false, status: 400, message: `That is not what this address takes${where}.` };
  }
  return { ok: true, data: parsed.data };
}

/** The answer for a body that was refused, as the address's other answers are written (JSON). */
export const refusedJson = (r: Extract<JsonInput<unknown>, { ok: false }>) =>
  Response.json({ ok: false, message: r.message }, { status: r.status });
