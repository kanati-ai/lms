/**
 * xAPI statements (decision 0016): checking a statement as the record store receives it, and the small helpers
 * shared by the store and cmi5. Self-contained, so it can be tested without a database.
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };
export type Agent = Obj;
export type Statement = Obj;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IRI = /^[a-z][a-z0-9+.-]*:[^\s]+$/i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const DURATION =
  /^P(?!$)(\d+(\.\d+)?Y)?(\d+(\.\d+)?M)?(\d+(\.\d+)?W)?(\d+(\.\d+)?D)?(T(?=\d)(\d+(\.\d+)?H)?(\d+(\.\d+)?M)?(\d+(\.\d+)?S)?)?$/;

/** The xAPI versions the store accepts, and the one it reports back for each. */
export function acceptedVersion(header: string | null): string | null {
  if (!header) return null;
  const v = header.trim();
  if (v === "2.0.0" || v === "2.0") return "2.0.0";
  if (v === "1.0" || /^1\.0\.\d+$/.test(v)) return "1.0.3";
  return null;
}

export const VERBS = {
  launched: "http://adlnet.gov/expapi/verbs/launched",
  initialized: "http://adlnet.gov/expapi/verbs/initialized",
  completed: "http://adlnet.gov/expapi/verbs/completed",
  passed: "http://adlnet.gov/expapi/verbs/passed",
  failed: "http://adlnet.gov/expapi/verbs/failed",
  abandoned: "https://w3id.org/xapi/adl/verbs/abandoned",
  waived: "https://w3id.org/xapi/adl/verbs/waived",
  terminated: "http://adlnet.gov/expapi/verbs/terminated",
  satisfied: "https://w3id.org/xapi/adl/verbs/satisfied",
  voided: "http://adlnet.gov/expapi/verbs/voided",
  answered: "http://adlnet.gov/expapi/verbs/answered",
} as const;

export const CMI5 = {
  category: "https://w3id.org/xapi/cmi5/context/categories/cmi5",
  moveOn: "https://w3id.org/xapi/cmi5/context/categories/moveon",
  sessionId: "https://w3id.org/xapi/cmi5/context/extensions/sessionid",
  masteryScore: "https://w3id.org/xapi/cmi5/context/extensions/masteryscore",
  launchMode: "https://w3id.org/xapi/cmi5/context/extensions/launchmode",
  launchUrl: "https://w3id.org/xapi/cmi5/context/extensions/launchurl",
  moveOnExt: "https://w3id.org/xapi/cmi5/context/extensions/moveon",
  launchParameters: "https://w3id.org/xapi/cmi5/context/extensions/launchparameters",
  progress: "https://w3id.org/xapi/cmi5/result/extensions/progress",
  reason: "https://w3id.org/xapi/cmi5/result/extensions/reason",
  courseType: "https://w3id.org/xapi/cmi5/activitytype/course",
} as const;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isLangMap = (v: unknown) => isObj(v) && Object.values(v).every((x) => typeof x === "string");

/** The agent as one key, for matching: its inverse functional identifier. Null when it has none (or more than one). */
export function agentKey(agent: unknown): string | null {
  if (!isObj(agent)) return null;
  const keys: string[] = [];
  if (typeof agent.mbox === "string") keys.push(`mbox:${agent.mbox.toLowerCase()}`);
  if (typeof agent.mbox_sha1sum === "string") keys.push(`sha1:${agent.mbox_sha1sum.toLowerCase()}`);
  if (typeof agent.openid === "string") keys.push(`openid:${agent.openid}`);
  if (
    isObj(agent.account) &&
    typeof agent.account.homePage === "string" &&
    typeof agent.account.name === "string"
  )
    keys.push(`account:${agent.account.homePage}|${agent.account.name}`);
  return keys.length === 1 ? (keys[0] as string) : null;
}

/** ISO 8601 duration in seconds (years and months counted as 365 and 30 days), or null. */
export function durationSeconds(d: unknown): number | null {
  if (typeof d !== "string" || !DURATION.test(d)) return null;
  const m =
    /^P(?:([\d.]+)Y)?(?:([\d.]+)M)?(?:([\d.]+)W)?(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/.exec(
      d,
    );
  if (!m) return null;
  const n = (i: number) => Number(m[i] ?? 0);
  return (
    n(1) * 31_536_000 + n(2) * 2_592_000 + n(3) * 604_800 + n(4) * 86_400 + n(5) * 3600 + n(6) * 60 + n(7)
  );
}

/** Seconds as an ISO 8601 duration, to the hundredth of a second. */
export const isoDuration = (seconds: number) => `PT${Math.max(0, Math.round(seconds * 100) / 100)}S`;

type Check = { ok: true; statement: Statement } | { ok: false; reason: string };

function noNulls(v: unknown, path: string): string | null {
  if (v === null) return `${path} is null; leave it out instead.`;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const r = noNulls(v[i], `${path}[${i}]`);
      if (r) return r;
    }
  } else if (isObj(v))
    for (const [k, x] of Object.entries(v)) {
      if (k === "extensions") continue;
      const r = noNulls(x, `${path}.${k}`);
      if (r) return r;
    }
  return null;
}

function checkAgent(a: unknown, path: string, allowGroup = true): string | null {
  if (!isObj(a)) return `${path} must be an object.`;
  const type = a.objectType ?? "Agent";
  if (type !== "Agent" && !(allowGroup && type === "Group"))
    return `${path}.objectType must be Agent${allowGroup ? " or Group" : ""}.`;
  if (a.name !== undefined && typeof a.name !== "string") return `${path}.name must be text.`;
  if (typeof a.mbox === "string" && !/^mailto:[^@\s]+@[^@\s]+$/i.test(a.mbox))
    return `${path}.mbox must be a mailto: address.`;
  if (
    a.mbox_sha1sum !== undefined &&
    !(typeof a.mbox_sha1sum === "string" && /^[0-9a-f]{40}$/i.test(a.mbox_sha1sum))
  )
    return `${path}.mbox_sha1sum must be 40 hexadecimal characters.`;
  if (a.openid !== undefined && !(typeof a.openid === "string" && IRI.test(a.openid)))
    return `${path}.openid must be a URI.`;
  if (a.account !== undefined) {
    if (
      !isObj(a.account) ||
      typeof a.account.homePage !== "string" ||
      !IRI.test(a.account.homePage) ||
      typeof a.account.name !== "string"
    )
      return `${path}.account needs a homePage (a URL) and a name.`;
  }
  const ids = ["mbox", "mbox_sha1sum", "openid", "account"].filter((k) => a[k] !== undefined).length;
  if (type === "Agent" && ids !== 1)
    return `${path} must have exactly one of mbox, mbox_sha1sum, openid or account.`;
  if (type === "Group") {
    if (ids > 1) return `${path} must have at most one identifier.`;
    if (a.member !== undefined) {
      if (!Array.isArray(a.member)) return `${path}.member must be a list.`;
      for (let i = 0; i < a.member.length; i++) {
        const r = checkAgent(a.member[i], `${path}.member[${i}]`, false);
        if (r) return r;
      }
    } else if (ids === 0) return `${path}: an anonymous group needs its members.`;
  }
  return null;
}

function checkActivity(o: Obj, path: string): string | null {
  if (typeof o.id !== "string" || !IRI.test(o.id)) return `${path}.id must be an IRI.`;
  if (o.definition !== undefined) {
    const d = o.definition;
    if (!isObj(d)) return `${path}.definition must be an object.`;
    if (d.name !== undefined && !isLangMap(d.name)) return `${path}.definition.name must be a language map.`;
    if (d.description !== undefined && !isLangMap(d.description))
      return `${path}.definition.description must be a language map.`;
    if (d.type !== undefined && !(typeof d.type === "string" && IRI.test(d.type)))
      return `${path}.definition.type must be an IRI.`;
    if (d.extensions !== undefined && !isObj(d.extensions))
      return `${path}.definition.extensions must be an object.`;
  }
  return null;
}

function checkObject(o: unknown, path: string, sub: boolean): string | null {
  if (!isObj(o)) return `${path} must be an object.`;
  const type = o.objectType ?? "Activity";
  if (type === "Activity") return checkActivity(o, path);
  if (type === "Agent" || type === "Group") return checkAgent(o, path);
  if (type === "StatementRef")
    return typeof o.id === "string" && UUID.test(o.id) ? null : `${path}.id must be a statement id.`;
  if (type === "SubStatement") {
    if (sub) return `${path}: a sub-statement can't contain another.`;
    for (const k of ["id", "stored", "version", "authority"])
      if (o[k] !== undefined) return `${path} can't have ${k}.`;
    return checkCore(o, path, true);
  }
  return `${path}.objectType isn't one xAPI allows.`;
}

function checkCore(s: Obj, path: string, sub: boolean): string | null {
  if (s.actor === undefined || s.verb === undefined || s.object === undefined)
    return `${path} needs an actor, a verb and an object.`;
  const a = checkAgent(s.actor, `${path}.actor`);
  if (a) return a;
  if (!isObj(s.verb) || typeof s.verb.id !== "string" || !IRI.test(s.verb.id))
    return `${path}.verb.id must be an IRI.`;
  if (s.verb.display !== undefined && !isLangMap(s.verb.display))
    return `${path}.verb.display must be a language map.`;
  const o = checkObject(s.object, `${path}.object`, sub);
  if (o) return o;
  if (s.result !== undefined) {
    const r = s.result;
    if (!isObj(r)) return `${path}.result must be an object.`;
    if (r.success !== undefined && typeof r.success !== "boolean")
      return `${path}.result.success must be true or false.`;
    if (r.completion !== undefined && typeof r.completion !== "boolean")
      return `${path}.result.completion must be true or false.`;
    if (r.duration !== undefined && durationSeconds(r.duration) === null)
      return `${path}.result.duration must be an ISO 8601 duration.`;
    if (r.score !== undefined) {
      const sc = r.score;
      if (!isObj(sc)) return `${path}.result.score must be an object.`;
      for (const k of ["scaled", "raw", "min", "max"])
        if (sc[k] !== undefined && typeof sc[k] !== "number")
          return `${path}.result.score.${k} must be a number.`;
      const { scaled, raw, min, max } = sc as Record<string, number | undefined>;
      if (scaled !== undefined && (scaled < -1 || scaled > 1))
        return `${path}.result.score.scaled must be from -1 to 1.`;
      if (min !== undefined && max !== undefined && min > max)
        return `${path}.result.score.min is more than max.`;
      if (raw !== undefined && ((min !== undefined && raw < min) || (max !== undefined && raw > max)))
        return `${path}.result.score.raw is outside min and max.`;
    }
  }
  if (s.context !== undefined) {
    const c = s.context;
    if (!isObj(c)) return `${path}.context must be an object.`;
    if (c.registration !== undefined && !(typeof c.registration === "string" && UUID.test(c.registration)))
      return `${path}.context.registration must be a UUID.`;
    if (c.instructor !== undefined) {
      const r = checkAgent(c.instructor, `${path}.context.instructor`);
      if (r) return r;
    }
    if (c.contextActivities !== undefined) {
      if (!isObj(c.contextActivities)) return `${path}.context.contextActivities must be an object.`;
      for (const [k, v] of Object.entries(c.contextActivities)) {
        if (!["parent", "grouping", "category", "other"].includes(k))
          return `${path}.context.contextActivities.${k} isn't allowed.`;
        for (const [i, act] of (Array.isArray(v) ? v : [v]).entries()) {
          if (!isObj(act)) return `${path}.context.contextActivities.${k}[${i}] must be an activity.`;
          const r = checkActivity(act, `${path}.context.contextActivities.${k}[${i}]`);
          if (r) return r;
        }
      }
    }
    if (c.extensions !== undefined && !isObj(c.extensions))
      return `${path}.context.extensions must be an object.`;
  }
  if (s.timestamp !== undefined && !(typeof s.timestamp === "string" && ISO_TIME.test(s.timestamp)))
    return `${path}.timestamp must be an ISO 8601 date and time.`;
  return null;
}

/** Tidies what xAPI allows either way, so stored statements have one shape: context activities as lists. */
function normalise(s: Obj): Obj {
  const out = structuredClone(s) as Obj;
  const ctx = out.context;
  if (isObj(ctx) && isObj(ctx.contextActivities))
    for (const [k, v] of Object.entries(ctx.contextActivities))
      ctx.contextActivities[k] = Array.isArray(v) ? v : [v as Json];
  if (isObj(out.object) && out.object.objectType === undefined) out.object.objectType = "Activity";
  if (isObj(out.object) && out.object.objectType === "SubStatement")
    out.object = normalise(out.object) as Json;
  return out;
}

/** Checks a statement as received and gives it what the store adds: an id, timestamp, stored time, authority and version. */
export function prepareStatement(
  input: unknown,
  add: { id?: string; stored: Date; authority: Agent; version: string },
): Check {
  if (!isObj(input)) return { ok: false, reason: "A statement must be a JSON object." };
  const nul = noNulls(input, "statement");
  if (nul) return { ok: false, reason: nul };
  const allowed = new Set([
    "id",
    "actor",
    "verb",
    "object",
    "result",
    "context",
    "timestamp",
    "stored",
    "authority",
    "version",
    "attachments",
    "objectType",
  ]);
  for (const k of Object.keys(input))
    if (!allowed.has(k)) return { ok: false, reason: `statement.${k} isn't part of xAPI.` };
  if (input.attachments !== undefined)
    return { ok: false, reason: "Attachments aren't supported by this record store yet." };
  if (input.id !== undefined && !(typeof input.id === "string" && UUID.test(input.id)))
    return { ok: false, reason: "statement.id must be a UUID." };
  if (add.id && input.id !== undefined && input.id !== add.id)
    return { ok: false, reason: "The statement's id doesn't match the statementId given." };
  if (
    input.version !== undefined &&
    !(typeof input.version === "string" && /^(1\.0(\.\d+)?|2\.0(\.\d+)?)$/.test(input.version))
  )
    return { ok: false, reason: "statement.version isn't one this record store accepts." };
  const bad = checkCore(input, "statement", false);
  if (bad) return { ok: false, reason: bad };
  if (isObj(input.verb) && input.verb.id === VERBS.voided) {
    if (!isObj(input.object) || input.object.objectType !== "StatementRef")
      return { ok: false, reason: "A voiding statement's object must be a StatementRef." };
  }
  const s = normalise(input);
  const stored = add.stored.toISOString();
  s.id = (input.id as string | undefined)?.toLowerCase() ?? add.id?.toLowerCase() ?? crypto.randomUUID();
  s.timestamp = (input.timestamp as string | undefined) ?? stored;
  s.stored = stored;
  s.authority = add.authority;
  s.version = (input.version as string | undefined) ?? add.version;
  return { ok: true, statement: s };
}

/** Two copies of a statement are the same if they match apart from what the store adds. */
export function sameStatement(a: Obj, b: Obj): boolean {
  // A timestamp the store filled in (from the stored time) wasn't sent, so it isn't compared.
  const strip = (s: Obj) => {
    const { stored, authority: _a, version: _v, timestamp, ...rest } = s;
    return JSON.stringify(sortKeys(timestamp === stored ? rest : { ...rest, timestamp: timestamp as Json }));
  };
  return strip(a) === strip(b);
}

function sortKeys(v: Json): Json {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (isObj(v))
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortKeys(v[k] as Json)]),
    );
  return v;
}

/** The categories a statement's context lists, by id. */
export function categories(s: Obj): string[] {
  const ctx = s.context;
  if (!isObj(ctx) || !isObj(ctx.contextActivities)) return [];
  const cat = ctx.contextActivities.category;
  return (Array.isArray(cat) ? cat : []).flatMap((c) => (isObj(c) && typeof c.id === "string" ? [c.id] : []));
}

export const objectIdOf = (s: Obj) => (isObj(s.object) && typeof s.object.id === "string" ? s.object.id : "");
export const verbOf = (s: Obj) => (isObj(s.verb) && typeof s.verb.id === "string" ? s.verb.id : "");
export const registrationOf = (s: Obj) =>
  isObj(s.context) && typeof s.context.registration === "string"
    ? s.context.registration.toLowerCase()
    : null;
export const sessionOf = (s: Obj) =>
  isObj(s.context) && isObj(s.context.extensions) && typeof s.context.extensions[CMI5.sessionId] === "string"
    ? (s.context.extensions[CMI5.sessionId] as string)
    : null;
export const resultOf = (s: Obj): Obj => (isObj(s.result) ? s.result : {});
export { isObj };
