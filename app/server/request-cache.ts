import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Answers kept for one request only, so a page that asks the same question many times (the site's settings, say)
 * asks the database once. Nothing is kept from one request to the next, so a change is seen by the very next page,
 * on every copy of the site. Outside a request (a scheduled job, a test) nothing is kept at all.
 */
const store = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

/** Runs one request's work with its own, empty, store of answers. */
export function withRequestCache<T>(work: () => T): T {
  return store.run(new Map(), work);
}

const ids = new WeakMap<object, number>();
let next = 0;
/**
 * A name for a database handle, so answers read through one transaction are never handed to another (a transaction
 * sees its own changes before they are saved; the request's own connection does not).
 */
export function scopeOf(db: object): string {
  let id = ids.get(db);
  if (id === undefined) {
    id = ++next;
    ids.set(db, id);
  }
  return `${id}`;
}

/** The answer to `key` already asked for in this request, else `make()`'s, kept for the rest of the request. */
export function remember<T>(key: string, make: () => Promise<T>): Promise<T> {
  const kept = store.getStore();
  if (!kept) return make();
  const have = kept.get(key);
  if (have) return have as Promise<T>;
  const answer = make();
  kept.set(key, answer);
  // A failed question is asked again next time rather than failing for the rest of the request.
  answer.catch(() => {
    if (kept.get(key) === answer) kept.delete(key);
  });
  return answer;
}

/** Forgets this request's answers whose key starts with `prefix`, after something they depend on has changed. */
export function forget(prefix: string) {
  const kept = store.getStore();
  if (!kept) return;
  for (const key of [...kept.keys()]) if (key.startsWith(prefix)) kept.delete(key);
}
