import type { Fetch } from "./config";

/**
 * Asking a hosting provider's API, for the two readers (decision 62): one request, read as JSON, with what went
 * wrong sorted into the few kinds an administrator needs to hear about. Nothing here throws, so a provider's fault
 * never stops the dashboard or the hourly jobs. Neither the token nor the answer is ever logged.
 */

/** How long a provider is waited for. */
const WAIT_MS = 15_000;

export type Answer =
  | { kind: "ok"; status: number; body: unknown }
  /** 401: the token is wrong, expired or deleted. */
  | { kind: "refused"; status: number }
  /** 403: the token works but lacks the permission for this. */
  | { kind: "denied"; status: number }
  /** 404: no such account, database or endpoint. */
  | { kind: "missing"; status: number }
  /** Any other answer, or one that is not JSON. */
  | { kind: "failed"; status: number }
  /** No answer at all. */
  | { kind: "unreachable" };

export async function ask(fetch: Fetch, url: string, init: RequestInit = {}): Promise<Answer> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(WAIT_MS) });
  } catch {
    return { kind: "unreachable" };
  }
  if (res.status === 401) return { kind: "refused", status: 401 };
  if (res.status === 403) return { kind: "denied", status: 403 };
  if (res.status === 404) return { kind: "missing", status: 404 };
  if (!res.ok) return { kind: "failed", status: res.status };
  try {
    return { kind: "ok", status: res.status, body: await res.json() };
  } catch {
    return { kind: "failed", status: res.status };
  }
}

/** A number from an answer, which may send it as a number or as a decimal in a string; null for anything else. */
export function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** The object at a path in an answer, or undefined. */
export function at(v: unknown, ...path: (string | number)[]): unknown {
  let here = v;
  for (const p of path) {
    if (here === null || typeof here !== "object") return undefined;
    here = (here as Record<string | number, unknown>)[p];
  }
  return here;
}

/**
 * The address the tests' stand-in answers at, in place of a provider's (HOSTING_TEST_BASE_URL), honoured only when it
 * is a localhost address, so a live site can never be pointed elsewhere by it.
 */
export function testBase(): string | null {
  const raw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.HOSTING_TEST_BASE_URL;
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return u.origin;
  } catch {
    // Not an address: the providers themselves.
  }
  return null;
}

/** Lines about a token that works but lacks something: the first starts "Works, but". */
export function worksBut(lines: string[]): string[] {
  const [first = "", ...rest] = lines;
  // "This token can't ..." reads on from "Works, but"; a provider's name keeps its capital.
  const on = first.startsWith("This ") ? `t${first.slice(1)}` : first;
  return [`Works, but ${on}`, ...rest];
}
