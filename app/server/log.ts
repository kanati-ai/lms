/**
 * The one format for everything the server writes to its log (docs/it/logs-and-alerts.md): a single line of JSON per
 * record, with the time, the level, a short event name and the details, written to the hosting's own log service
 * (standard output and error on a server of the organisation's own; Workers Logs on Cloudflare).
 *
 * Every value is cleaned before it is written, so a record never holds a sign-in link's code, a password, a key or
 * an email address, and every value is encoded as JSON, so nothing a visitor sends can start a line of its own and
 * pass for a record the site wrote. This file imports nothing, so the server's start-up and the command-line tools
 * can use it as well as the site.
 */

export type LogLevel = "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const HIDDEN = "[hidden]";
const MAX_TEXT = 1_000;
const MAX_KEYS = 40;
const MAX_ITEMS = 20;
const MAX_DEPTH = 4;

/** Field names whose values are never written, whatever they hold. */
const SECRET_NAME =
  /pass(word|phrase)?|secret|token|authori[sz]ation|cookie|api.?key|signature|^otp$|^email$|^to$|^cc$|^bcc$|^replyto$/i;

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** The value of each part of a query in a web address (?token=..., &email=...), leaving the names. */
const QUERY_VALUE = /([?&][^=&\s#"'<>]{1,64}=)[^&\s#"'<>]*/g;
/** A key or token sent in a header-like form. */
const CREDENTIAL = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
/** The database's report of a value that clashed: "Key (email)=(someone@example.org) already exists." */
const DATABASE_VALUE = /(Key \([^)]{1,200}\)=\()[^)]*(\))/g;

/** Text with addresses' query values, emails, credentials and database values hidden, cut to a sensible length. */
export function scrub(text: string): string {
  const cleaned = text
    .replace(QUERY_VALUE, `$1${HIDDEN}`)
    .replace(CREDENTIAL, `$1 ${HIDDEN}`)
    .replace(DATABASE_VALUE, `$1${HIDDEN}$2`)
    .replace(EMAIL, "[email]");
  return cleaned.length > MAX_TEXT ? `${cleaned.slice(0, MAX_TEXT)}...` : cleaned;
}

/**
 * The part of a web address a record keeps: the path, never the query (which carries sign-in codes, search words and
 * email addresses), with any email address and any long code in the path hidden too.
 */
export function safePath(address: string): string {
  let path = address;
  try {
    path = new URL(address, "http://site.invalid").pathname;
  } catch {
    path = address.split(/[?#]/)[0] ?? "";
  }
  const segments = path.split("/").map((segment) => {
    let s = segment;
    try {
      s = decodeURIComponent(segment);
    } catch {
      // Left as it came.
    }
    if (s.includes("@")) return "[email]";
    // A long random code (a launch's or a file's key); ids are 36 characters and stay.
    if (s.length >= 40) return HIDDEN;
    return segment;
  });
  // A cmi5 or xAPI launch's session is its own credential (app/routes/xapi-session.ts).
  const joined = segments.join("/").replace(/^\/xapi-session\/[^/]+/, `/xapi-session/${HIDDEN}`);
  return joined.length > 300 ? `${joined.slice(0, 300)}...` : joined;
}

/** An error as a record holds it: its kind, its cleaned message, its code and where it happened. */
export function errorFields(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const e = error as Error & { code?: unknown; status?: unknown };
    const out: Record<string, unknown> = { name: e.name, message: scrub(e.message) };
    if (typeof e.code === "string" || typeof e.code === "number") out.code = e.code;
    if (typeof e.status === "number") out.status = e.status;
    if (e.stack)
      out.stack = e.stack
        .split("\n")
        .slice(1, 9)
        .map((line) => scrub(line.trim()));
    if (e.cause !== undefined && e.cause !== error) out.cause = clean(e.cause, 1);
    return out;
  }
  return { message: scrub(typeof error === "string" ? error : safeText(error)) };
}

function safeText(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** A value made safe to write: strings cleaned, secrets' fields hidden, nesting and length limited. */
function clean(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") return scrub(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Error) return errorFields(value);
  if (depth >= MAX_DEPTH) return "[more]";
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => clean(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS))
      out[k] = SECRET_NAME.test(k) ? HIDDEN : clean(v, depth + 1);
    return out;
  }
  return scrub(String(value));
}

/** Where records go: the console, which the hosting collects. Tests read the same lines. */
const write: Record<LogLevel, (line: string) => void> = {
  info: (line) => console.log(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

/**
 * One record, in the one format: `{"time":..., "level":..., "event":..., ...details}` on a single line. The event
 * name is the site's own short name (such as "sign-in.refused"); the details are cleaned as above.
 */
export function logRecord(level: LogLevel, event: string, fields: LogFields = {}): string {
  const details = clean(fields, 0) as Record<string, unknown>;
  const record: Record<string, unknown> = {
    time: new Date().toISOString(),
    level,
    event: scrub(event).slice(0, 80),
  };
  for (const [k, v] of Object.entries(details)) if (!(k in record)) record[k] = v;
  // JSON keeps every line break and control character encoded; the two separators JSON allows raw are encoded too.
  const line = JSON.stringify(record)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  write[level](line);
  return line;
}

export const logEvent = (event: string, fields?: LogFields) => logRecord("info", event, fields);
export const logWarning = (event: string, fields?: LogFields) => logRecord("warn", event, fields);
/** Something that went wrong: where (the event name), the error and any details. */
export const logError = (event: string, error: unknown, fields: LogFields = {}) =>
  logRecord("error", event, { ...fields, error: errorFields(error) });
