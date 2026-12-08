/**
 * The parts of Review notes (decision 65) that the page and the server share: where a note was left, said without
 * any sign-in code or other token in the address, and a short, stable CSS selector for the part of the page it is on.
 * Nothing here touches the page directly, so the unit tests can check it with a small stand-in for the page.
 */

/** Limits on what a note keeps. */
export const NOTE_LIMITS = {
  text: 4000,
  path: 500,
  title: 200,
  selector: 300,
  elementText: 120,
} as const;

const HIDDEN = "[hidden]";

/** Words in a query part's name that mark its value as a secret or sign-in material, whatever it holds. */
const SECRET_WORDS = new Set([
  "token",
  "code",
  "key",
  "secret",
  "sig",
  "signature",
  "auth",
  "session",
  "pass",
  "password",
  "otp",
  "nonce",
  "state",
  "ticket",
  "hash",
  "jwt",
  "email",
  "t",
  "k",
]);

/** True when a query part's name is a secret's: one of its words is, or it ends in token, key or secret (apiKey). */
export function secretName(name: string): boolean {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return words.some((w) => SECRET_WORDS.has(w)) || /(token|key|secret)$/i.test(name);
}
/** A database id: kept, since it says which course, person or group the page is about. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True when a value looks like a token rather than words or an id: an email address, or a long run of letters,
 * digits and URL-safe symbols with both letters and digits in it.
 */
export function looksLikeToken(value: string): boolean {
  if (value.includes("@")) return true;
  if (ID.test(value)) return false;
  if (value.length < 24) return false;
  // Words and numbers joined by hyphens or underscores (a course's name in an address) are not a token.
  if (value.split(/[-_]/).every((part) => /^[a-z]+$|^[0-9]+$/.test(part))) return false;
  return /^[A-Za-z0-9._~+/=-]+$/.test(value) && /[0-9]/.test(value) && /[A-Za-z]/.test(value);
}

/**
 * The page's address as a note keeps it: the path and query, with the value of any query part named like a secret,
 * or holding something that looks like a token or an email address, replaced by "[hidden]", and the same done to
 * any part of the path. The fragment is dropped. The result is cut to the length a note keeps.
 */
export function safeAddress(pathname: string, search = ""): string {
  const path = (pathname.startsWith("/") ? pathname : `/${pathname}`)
    .split("/")
    .map((segment) => {
      let s = segment;
      try {
        s = decodeURIComponent(segment);
      } catch {
        // Left as it came.
      }
      return looksLikeToken(s) ? HIDDEN : segment;
    })
    .join("/");
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const kept: string[] = [];
  for (const [name, value] of params) {
    const hide = secretName(name) || looksLikeToken(value);
    kept.push(`${encodeURIComponent(name)}=${hide ? HIDDEN : encodeURIComponent(value)}`);
  }
  const address = kept.length ? `${path}?${kept.join("&")}` : path;
  return address.slice(0, NOTE_LIMITS.path);
}

/** Text as a note keeps it: spaces run together, trimmed, and cut to a length. */
export function clip(text: string | null | undefined, length: number): string {
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, length);
}

/** The little of an element that a selector reads: what the page's own elements have. */
export interface SelectorElement {
  tagName: string;
  getAttribute(name: string): string | null;
  getAttributeNames(): string[];
  parentElement: SelectorElement | null;
  readonly children: ArrayLike<SelectorElement>;
}

/** An id made by the page's code as it is drawn (React's useId, say), which can change from one visit to the next. */
const MADE_ID = /^(:|«|_r_|radix-|headlessui-)|[:«»]|\d{4,}/;
/** Attributes that say what a part is and stay the same between visits, best first. */
const STABLE_ATTRIBUTES = ["data-testid", "name", "aria-label", "role", "href", "for", "type"];
/** data-* attributes that only say how a part looks at the moment (open, pressed, its state), never what it is. */
const PASSING_DATA = /^data-(state|open|on|active|selected|hover|focus|pressed|theme|sheet|k-|demo-)/;

/** A value quoted for a CSS attribute selector. */
export function cssString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ")}"`;
}

/** An id as a selector: #id when it is a plain name, otherwise [id="..."]. */
function idSelector(id: string): string {
  return /^[A-Za-z][A-Za-z0-9_-]*$/.test(id) ? `#${id}` : `[id=${cssString(id)}]`;
}

/** The selectors that could name this element alone, best first: its own id, data-* attributes, then roles and names. */
function ownCandidates(el: SelectorElement): string[] {
  const tag = el.tagName.toLowerCase();
  const out: string[] = [];
  // The id attribute itself: a form's id property is its field named "id" when it has one, not its id.
  const ownId = el.getAttribute("id") ?? "";
  if (ownId && !MADE_ID.test(ownId)) out.push(idSelector(ownId));
  for (const name of el.getAttributeNames()) {
    if (!name.startsWith("data-") || PASSING_DATA.test(name)) continue;
    const value = el.getAttribute(name) ?? "";
    if (value.length > 80) continue;
    out.push(value === "" ? `[${name}]` : `[${name}=${cssString(value)}]`);
  }
  for (const name of STABLE_ATTRIBUTES) {
    const value = el.getAttribute(name);
    if (value === null || value === "" || value.length > 80) continue;
    if (name === "href" && looksLikeToken(value)) continue;
    out.push(`${tag}[${name}=${cssString(value)}]`);
  }
  return out;
}

/** The element's place among its parent's children of the same tag, as :nth-of-type, or just its tag when it is the only one. */
function positional(el: SelectorElement): string {
  const tag = el.tagName.toLowerCase();
  const parent = el.parentElement;
  if (!parent) return tag;
  const same = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
  if (same.length <= 1) return tag;
  return `${tag}:nth-of-type(${same.indexOf(el) + 1})`;
}

/**
 * A short CSS selector that finds this element again on the page: its own id or a data-* attribute when that names
 * it alone, then a role, name or label; otherwise the nearest ancestor that can be named that way, followed by the
 * steps down to the element. `count` says how many elements on the page a selector finds. At most four steps, and
 * never longer than a note keeps: a selector that cannot be made unique within that is kept as the best there is.
 */
export function selectorFor(el: SelectorElement, count: (selector: string) => number): string {
  const unique = (s: string) => {
    try {
      return count(s) === 1;
    } catch {
      return false;
    }
  };
  for (const c of ownCandidates(el)) if (unique(c)) return c;
  const steps: string[] = [];
  let at: SelectorElement | null = el;
  for (let depth = 0; at && depth < 4; depth++) {
    const tag = at.tagName.toLowerCase();
    if (tag === "html" || tag === "body") break;
    steps.unshift(positional(at));
    const parent: SelectorElement | null = at.parentElement;
    if (!parent) break;
    const tail = steps.join(" > ");
    for (const anchor of ownCandidates(parent)) {
      const s = `${anchor} > ${tail}`;
      if (s.length <= NOTE_LIMITS.selector && unique(s)) return s;
    }
    if (unique(tail)) return tail;
    at = parent;
  }
  return steps.join(" > ").slice(0, NOTE_LIMITS.selector);
}
