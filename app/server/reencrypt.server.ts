import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { COPY_HASHES, COPY_PLACES } from "./copy-places.ts";
import {
  isSealedPersonal,
  openPersonal,
  PERSONAL_JSON_MARK,
  PERSONAL_MARK,
  type Purpose,
  personalBody,
  previousSecretFor,
  reencrypt,
  searchHash,
} from "./crypto.server.ts";
import { indexTexts, isErasedAddress } from "./person-index.ts";

/**
 * Writes every encrypted value the site keeps again under its current secret (decision 0039), so the previous
 * secret can be removed. Plain SQL on any PostgreSQL connection, so the command-line script needs no build step.
 * Each value is replaced only if it has not changed since it was read; running it again changes nothing.
 */

export interface Queryable {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

type Again = { status: "current" } | { status: "rewritten"; value: string } | { status: "unreadable" };

/** Where encrypted values are kept: the table, its key columns, the encrypted column and which rows hold one. */
interface Place {
  name: string;
  table: string;
  keys: string[];
  column: string;
  where?: string;
  again: (secret: string, stored: string) => Promise<Again>;
  /** True for a JSON column whose encrypted value is stored as a JSON string. */
  json?: boolean;
  /** For a value kept inside a JSON column: how to read it as text, and how to write $1 in its place. */
  inside?: { read: string; write: string };
  /** What to do with a value neither secret can read; true when it was dealt with. */
  unreadable?: (db: Queryable, row: Record<string, unknown>) => Promise<boolean>;
}

const ours =
  (purpose: Purpose) =>
  (secret: string, stored: string): Promise<Again> =>
    reencrypt(secret, stored, purpose);

/**
 * The keys that sign the tokens of Claude's connection (decision 0015), which the sign-in library keeps encrypted
 * with the site's secret in its own form. Rewritten in that same form, so tokens already issued stay valid.
 */
async function signingKey(secret: string, stored: string): Promise<Again> {
  let sealed: string;
  try {
    sealed = JSON.parse(stored) as string;
  } catch {
    return { status: "unreadable" };
  }
  const open = async (s: string) => symmetricDecrypt({ key: s, data: sealed }).catch(() => null);
  if ((await open(secret)) !== null) return { status: "current" };
  const previous = previousSecretFor(secret);
  const plain = previous ? await open(previous) : null;
  if (plain === null) return { status: "unreadable" };
  return { status: "rewritten", value: JSON.stringify(await symmetricEncrypt({ key: secret, data: plain })) };
}

/** People's names, addresses and other personal values (decision 0059): their mark is kept, the body rewritten. */
async function personal(secret: string, stored: string): Promise<Again> {
  const { body, json } = personalBody(stored);
  const next = await reencrypt(secret, body, "personal-data");
  return next.status === "rewritten"
    ? { status: "rewritten", value: (json ? PERSONAL_JSON_MARK : PERSONAL_MARK) + next.value }
    : next;
}

/** Results stored encrypted (decision 0059): each sealed column of the results tables. */
const RESULT_PLACES: Place[] = (
  [
    ["Exam answers", "exam_attempts", "answers", true],
    ["Exam scores", "exam_attempts", "score", false],
    ["Exam highest scores", "exam_attempts", "max_score", false],
    ["Exam percentages", "exam_attempts", "percent", false],
    ["Exam passes", "exam_attempts", "passed", false],
    ["Exam marks", "exam_attempts", "results", true],
    ["Answers to questions", "question_responses", "response", true],
    ["Whether answers were right", "question_responses", "correct", false],
    ["Answer scores", "question_responses", "score", false],
    ["What SCORM courses saved", "scorm_attempts", "data", true],
    ["SCORM scores", "scorm_attempts", "score_percent", false],
    ["Exam results before a change", "exam_result_changes", "before", true],
    ["Exam results after a change", "exam_result_changes", "after", true],
    ["Names on certificates", "certificates", "learner_name", false],
    ["Follow-up quiz results", "follow_ups", "results", true],
  ] as const
).map(([name, table, column, json]) => ({
  name,
  table,
  keys: ["id"],
  column,
  json,
  where: json
    ? `jsonb_typeof("${column}") = 'string' and "${column}" #>> '{}' like 'pdj:%'`
    : `"${column}" like 'pdj:%'`,
  again: personal,
}));

/** Each copy's text column (decision 0059), re-encrypted as the other places are. */
const COPY_TEXT_PLACES: Place[] = COPY_PLACES.flatMap((p) =>
  (p.text ?? []).map((column) => ({
    name: `Copies of names: ${p.table} ${column}`,
    table: p.table,
    keys: p.keys,
    column,
    where: `"${column}" like 'pd%'`,
    again: personal,
  })),
);

export const ENCRYPTED_PLACES: readonly Place[] = [
  ...RESULT_PLACES,
  ...COPY_TEXT_PLACES,
  {
    // A learner's answers to a feedback form (decision 0074).
    name: "Answers to feedback forms",
    table: "form_responses",
    keys: ["enrolment_id", "item_id"],
    column: "answers",
    json: true,
    where: `jsonb_typeof("answers") = 'string' and "answers" #>> '{}' like 'pdj:%'`,
    again: personal,
  },
  {
    name: "Learning record results",
    table: "xapi_statements",
    keys: ["id"],
    column: "statement",
    inside: {
      read: `"statement"->>'result'`,
      write: `jsonb_set("statement", '{result}', to_jsonb($1::text))`,
    },
    where: `jsonb_typeof("statement"->'result') = 'string' and "statement"->>'result' like 'pdj:%'`,
    again: personal,
  },
  {
    name: "People's names",
    table: "user",
    keys: ["id"],
    column: "name",
    where: "name like 'pd:%'",
    again: personal,
  },
  {
    name: "People's email addresses",
    table: "user",
    keys: ["id"],
    column: "email",
    where: "email like 'pd:%'",
    again: personal,
  },
  {
    name: "Personal profile fields",
    table: "person_fields",
    keys: ["user_id", "field_key"],
    column: "value",
    where: "encrypted",
    again: ours("profile-field"),
  },
  {
    name: "Exam adjustment notes",
    table: "exam_adjustments",
    keys: ["id"],
    column: "note",
    where: "note like 'v2:%' or note like 'v1:%'",
    again: ours("exam-adjustment-note"),
  },
  {
    name: "AI connection key",
    table: "site_secrets",
    keys: ["key"],
    column: "value",
    where: "key = 'ai:anthropic'",
    again: ours("ai-key"),
  },
  {
    name: "Payments key and webhook secret",
    table: "site_secrets",
    keys: ["key"],
    column: "value",
    where: "key like 'payments:%'",
    again: ours("payments"),
  },
  {
    name: "Single sign-on client secrets",
    table: "site_secrets",
    keys: ["key"],
    column: "value",
    where: "key like 'sso:%'",
    again: ours("sso"),
  },
  {
    name: "Webhook signing secrets",
    table: "site_secrets",
    keys: ["key"],
    column: "value",
    where: "key like 'webhooks:%'",
    again: ours("webhooks"),
  },
  {
    name: "Hosting account keys",
    table: "site_secrets",
    keys: ["key"],
    column: "value",
    where: "key like 'hosting:%'",
    again: ours("hosting"),
  },
  {
    name: "xAPI forwarding secret",
    table: "xapi_forwarding",
    keys: ["id"],
    column: "secret_encrypted",
    again: ours("xapi-forwarding"),
  },
  {
    name: "Multi-factor authentication keys",
    table: "sign_in_checks",
    keys: ["user_id"],
    column: "secret",
    again: ours("sign-in-check"),
  },
  {
    name: "Feedback status checks",
    table: "feedback_reports",
    keys: ["id"],
    column: "check",
    where: '"check" is not null',
    again: ours("feedback-check"),
  },
  {
    name: "Claude connection signing keys",
    table: "jwks",
    keys: ["id"],
    column: "private_key",
    again: signingKey,
    // A signing key the site cannot read can never sign again. It is retired rather than deleted, so tokens it
    // signed still check out until they expire, and the sign-in library makes a new key when next needed.
    // One already out of date is left as it is.
    unreadable: async (db, row) => {
      await db.query(
        `update "jwks" set "expires_at" = now() where "id" = $1 and ("expires_at" is null or "expires_at" > now())`,
        [row.id],
      );
      return true;
    },
  },
];

export interface PlaceResult {
  name: string;
  rewritten: number;
  alreadyCurrent: number;
  /** Values neither secret can read; left as they are. */
  unreadable: number;
  /** Signing keys neither secret can read, retired so a new one is made. */
  retired: number;
}

const q = (name: string) => `"${name}"`;

export async function reencryptAll(db: Queryable, secret: string): Promise<PlaceResult[]> {
  const results: PlaceResult[] = [];
  for (const p of ENCRYPTED_PLACES) {
    const result: PlaceResult = { name: p.name, rewritten: 0, alreadyCurrent: 0, unreadable: 0, retired: 0 };
    const keyList = p.keys.map(q).join(", ");
    const read = p.inside ? p.inside.read : p.json ? `${q(p.column)} #>> '{}'` : q(p.column);
    const { rows } = await db.query(
      `select ${keyList}, ${read} as stored from ${q(p.table)}${p.where ? ` where ${p.where}` : ""}`,
    );
    for (const row of rows) {
      const stored = String(row.stored ?? "");
      const next = await p.again(secret, stored);
      if (next.status === "current") result.alreadyCurrent++;
      else if (next.status === "unreadable") {
        if (p.unreadable && (await p.unreadable(db, row))) result.retired++;
        else result.unreadable++;
      } else {
        const match = p.keys.map((k, i) => `${q(k)} = $${i + 3}`).join(" and ");
        const done = await db.query(
          p.inside
            ? `update ${q(p.table)} set ${q(p.column)} = ${p.inside.write} where ${read} = $2 and ${match}`
            : p.json
              ? `update ${q(p.table)} set ${q(p.column)} = to_jsonb($1::text) where ${read} = $2 and ${match}`
              : `update ${q(p.table)} set ${q(p.column)} = $1 where ${q(p.column)} = $2 and ${match}`,
          [next.value, stored, ...p.keys.map((k) => row[k])],
        );
        if (done.rowCount) result.rewritten++;
      }
    }
    results.push(result);
  }
  for (const p of COPY_PLACES)
    for (const c of p.json ?? []) results.push(await reencryptLeaves(db, secret, p, c));
  results.push(await rehashCopies(db, secret));
  results.push(await reindexPeople(db, secret));
  return results;
}

/** Re-encrypts each encrypted piece of text inside a JSON copy (`sealedLeaves`), leaving its ids as they are. */
async function reencryptLeaves(
  db: Queryable,
  secret: string,
  p: (typeof COPY_PLACES)[number],
  column: string,
): Promise<PlaceResult> {
  const result: PlaceResult = {
    name: `Copies of names: ${p.table} ${column}`,
    rewritten: 0,
    alreadyCurrent: 0,
    unreadable: 0,
    retired: 0,
  };
  const keyList = p.keys.map(q).join(", ");
  const { rows } = await db.query(
    `select ${keyList}, ${q(column)} as v from ${q(p.table)} where ${q(column)}::text like '%"pd%'`,
  );
  for (const row of rows) {
    let changed = false;
    let unreadable = false;
    const walk = async (v: unknown): Promise<unknown> => {
      if (isSealedPersonal(v)) {
        const next = await personal(secret, v as string);
        if (next.status === "rewritten") {
          changed = true;
          return next.value;
        }
        if (next.status === "unreadable") unreadable = true;
        return v;
      }
      if (Array.isArray(v)) return Promise.all(v.map(walk));
      if (v && typeof v === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = await walk(x);
        return out;
      }
      return v;
    };
    const next = await walk(row.v);
    if (unreadable) result.unreadable++;
    if (!changed) {
      if (!unreadable) result.alreadyCurrent++;
      continue;
    }
    const match = p.keys.map((k, i) => `${q(k)}::text = $${i + 2}`).join(" and ");
    await db.query(`update ${q(p.table)} set ${q(column)} = $1::jsonb where ${match}`, [
      JSON.stringify(next),
      ...p.keys.map((k) => String(row[k])),
    ]);
    result.rewritten++;
  }
  return result;
}

/** The hashes copies are found by (an email's address, a buyer's address, another system's reference), made again. */
async function rehashCopies(db: Queryable, secret: string): Promise<PlaceResult> {
  const result: PlaceResult = {
    name: "Hashes of copied addresses and references",
    rewritten: 0,
    alreadyCurrent: 0,
    unreadable: 0,
    retired: 0,
  };
  for (const h of COPY_HASHES) {
    const keyList = h.keys.map(q).join(", ");
    const { rows } = await db.query(
      `select ${keyList}, ${q(h.column)} as v, ${q(h.hash)} as hash from ${q(h.table)} where ${q(h.column)} is not null`,
    );
    for (const row of rows) {
      const plain = await openPersonal(secret, row.v);
      if (typeof plain !== "string" || isSealedPersonal(plain)) {
        result.unreadable++;
        continue;
      }
      const hash = await searchHash(
        secret,
        h.kind === "email" ? `e:${plain.trim().toLowerCase()}` : `r:${plain}`,
      );
      if (row.hash === hash) {
        result.alreadyCurrent++;
        continue;
      }
      const match = h.keys.map((k, i) => `${q(k)}::text = $${i + 2}`).join(" and ");
      await db.query(`update ${q(h.table)} set ${q(h.hash)} = $1 where ${match}`, [
        hash,
        ...h.keys.map((k) => String(row[k])),
      ]);
      result.rewritten++;
    }
  }
  return result;
}

/**
 * The search index of people and the hash of each address, made again with the current secret's search key
 * (decision 0059): the hashes made with the previous one stop matching once it is removed. Running it again
 * changes nothing.
 */
async function reindexPeople(db: Queryable, secret: string): Promise<PlaceResult> {
  const result: PlaceResult = {
    name: "Search index of people",
    rewritten: 0,
    alreadyCurrent: 0,
    unreadable: 0,
    retired: 0,
  };
  const { rows } = await db.query(`select "id", "name", "email", "email_hash" from "user"`);
  for (const row of rows) {
    const name = await openPersonal(secret, row.name);
    const email = await openPersonal(secret, row.email);
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      isSealedPersonal(name) ||
      isSealedPersonal(email)
    ) {
      result.unreadable++;
      continue;
    }
    // An erased person is in neither the index nor the hashes (decision 0059).
    const erased = isErasedAddress(email);
    const hashes = erased
      ? []
      : [...new Set(await Promise.all(indexTexts(name, email).map((t) => searchHash(secret, t))))];
    const emailHash = erased ? null : await searchHash(secret, `e:${email.trim().toLowerCase()}`);
    const { rows: had } = await db.query(`select "hash" from "person_search" where "user_id" = $1`, [row.id]);
    const same =
      row.email_hash === emailHash &&
      had.length === hashes.length &&
      had.every((h) => hashes.includes(String(h.hash)));
    if (same) {
      result.alreadyCurrent++;
      continue;
    }
    await db.query(`update "user" set "email_hash" = $1 where "id" = $2`, [emailHash, row.id]);
    await db.query(`delete from "person_search" where "user_id" = $1`, [row.id]);
    await db.query(
      `insert into "person_search" ("user_id", "hash") select $1, unnest($2::text[]) on conflict do nothing`,
      [row.id, hashes],
    );
    result.rewritten++;
  }
  return result;
}
