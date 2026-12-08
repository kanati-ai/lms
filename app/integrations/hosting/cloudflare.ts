import { type Answer, ask, at, num, testBase, worksBut } from "./call";
import type { CloudflareKeys, Fetch, Reading, ReadResult } from "./config";
import { CLOUDFLARE, R2_CLASS_A, R2_CLASS_B } from "./prices";

/**
 * Reading the organisation's Cloudflare account (decision 62), with a read-only API token: this month's use from
 * Cloudflare's GraphQL analytics (developers.cloudflare.com/analytics/graphql-api), the plan from the account's
 * subscriptions, and Cloudflare's own charges for the billing period so far from its billable-usage API, which is
 * early access. The fetch is given, so the tests use recorded answers and never the network.
 *
 * Each part is asked on its own, so one Cloudflare cannot answer (a dataset it does not have, a permission the
 * token lacks) leaves the others read, and the reason is kept in words.
 *
 * Field names checked against Cloudflare's documentation on 30 November 2026. Not confirmed there, and so read
 * defensively: whether workersInvocationsAdaptive has a summed CPU time (the documentation shows only cpuTimeP50
 * and cpuTimeP99, so CPU time is worked out from the middle value and marked Our estimate), and the exact shape of
 * emailSendingAdaptiveGroups at account level (counted with `count`).
 */

export const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";

export function cloudflareBase(): string {
  const test = testBase();
  return test ? `${test}/cloudflare/client/v4` : CLOUDFLARE_API;
}

const headers = (token: string) => ({ authorization: `Bearer ${token}`, "content-type": "application/json" });

export const NO_ANALYTICS =
  "This token can't read analytics, so this month's use can't be read: give it Account Analytics: Read.";
export const NO_BILLING =
  "This token can't read billing, so Cloudflare's charges will show as Our estimate: give it Billing: Read.";
export const REFUSED =
  "Cloudflare didn't accept the token. Check that it was copied in full and hasn't been deleted or expired, then enter it again.";
export const UNREACHABLE =
  "Cloudflare couldn't be reached just now. It may be a short break in Cloudflare's service or in this site's connection; the site tries again tomorrow.";
const NO_EMAILS =
  "Cloudflare didn't give the number of emails sent, so emails aren't counted here. Cloudflare's own figures for your account still include them.";
const BILLING_UNAVAILABLE =
  "Cloudflare's billing figures couldn't be read (that part of Cloudflare is new and may change), so the charges show as Our estimate.";

/** The first moment of the month `now` is in (UTC, as Cloudflare's analytics count) and `now` itself. */
export function monthSoFar(now: Date): { from: string; to: string; fromDate: string; toDate: string } {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return {
    from: from.toISOString(),
    to: now.toISOString(),
    fromDate: from.toISOString().slice(0, 10),
    toDate: now.toISOString().slice(0, 10),
  };
}

type Part =
  | { ok: true; rows: unknown[] }
  | { ok: false; why: "refused" | "denied" | "absent" | "failed" | "unreachable" };

/** One GraphQL question about the account: the rows of one dataset. */
async function dataset(
  fetch: Fetch,
  keys: CloudflareKeys,
  name: string,
  args: string,
  fields: string,
  vars: Record<string, string>,
): Promise<Part> {
  const query = `query HostingUsage($accountTag: string, $from: string, $to: string, $fromDate: string, $toDate: string) {
  viewer { accounts(filter: { accountTag: $accountTag }) { ${name}(limit: 10000, filter: ${args}) { ${fields} } } }
}`;
  const answer = await ask(fetch, `${cloudflareBase()}/graphql`, {
    method: "POST",
    headers: headers(keys.token),
    body: JSON.stringify({ query, variables: { accountTag: keys.accountId, ...vars } }),
  });
  if (answer.kind !== "ok") return { ok: false, why: whyOf(answer) };
  const errors = at(answer.body, "errors");
  if (Array.isArray(errors) && errors.length > 0) {
    const words = errors.map((e) => String(at(e, "message") ?? "")).join(" ");
    if (/authenticat/i.test(words)) return { ok: false, why: "refused" };
    if (/authori[sz]|permission|not allowed|access/i.test(words)) return { ok: false, why: "denied" };
    if (/unknown field|cannot query field|unknown type|not found|doesn't exist|does not exist/i.test(words))
      return { ok: false, why: "absent" };
    return { ok: false, why: "failed" };
  }
  const accounts = at(answer.body, "data", "viewer", "accounts");
  if (!Array.isArray(accounts)) return { ok: false, why: "failed" };
  // No account in the answer: the token can't see this account at all.
  if (accounts.length === 0) return { ok: false, why: "denied" };
  const rows = at(accounts[0], name);
  return Array.isArray(rows) ? { ok: true, rows } : { ok: false, why: "failed" };
}

function whyOf(a: Answer): "refused" | "denied" | "failed" | "unreachable" {
  if (a.kind === "refused") return "refused";
  if (a.kind === "denied") return "denied";
  if (a.kind === "unreachable") return "unreachable";
  return "failed";
}

/** A REST question about the account: its `result`, or why there is none. */
async function rest(
  fetch: Fetch,
  keys: CloudflareKeys,
  path: string,
): Promise<
  | { ok: true; result: unknown }
  | { ok: false; why: "refused" | "denied" | "missing" | "failed" | "unreachable" }
> {
  const answer = await ask(fetch, `${cloudflareBase()}${path}`, { headers: headers(keys.token) });
  if (answer.kind === "missing") return { ok: false, why: "missing" };
  if (answer.kind !== "ok") return { ok: false, why: whyOf(answer) };
  if (at(answer.body, "success") === false) return { ok: false, why: "failed" };
  return { ok: true, result: at(answer.body, "result") };
}

const sumOf = (rows: unknown[], ...path: string[]) =>
  rows.reduce<number | null>((total, r) => {
    const v = num(at(r, ...path));
    return v === null ? total : (total ?? 0) + v;
  }, null);

/** The plan's name from the account's subscriptions: the Workers plan, or null when none is named. */
export function workersPlan(result: unknown): string | null {
  if (!Array.isArray(result)) return null;
  for (const s of result) {
    const name = at(s, "rate_plan", "public_name");
    const id = at(s, "rate_plan", "id");
    if (typeof name === "string" && /workers/i.test(name)) return name.trim();
    if (typeof id === "string" && /workers/i.test(id))
      return typeof name === "string" && name ? name : "Workers plan";
  }
  return null;
}

/** Cloudflare's own charges for the period so far, from its billable-usage answer; null when it gives none. */
export function billedFrom(result: unknown): { amount: number; currency: string } | null {
  if (!Array.isArray(result)) return null;
  let amount = 0;
  let currency = "";
  let any = false;
  for (const r of result) {
    const cost = num(at(r, "BilledCost"));
    if (cost === null) continue;
    any = true;
    amount += cost;
    const c = at(r, "BillingCurrency");
    if (!currency && typeof c === "string" && c) currency = c.toUpperCase();
  }
  // An empty list is a period with nothing charged yet beyond the plan.
  if (!any && result.length > 0) return null;
  return { amount: Math.round(amount * 100) / 100, currency: currency || "USD" };
}

export async function readCloudflare(
  keys: CloudflareKeys,
  options: { fetch: Fetch; now: Date },
): Promise<ReadResult> {
  const { fetch, now } = options;
  const range = monthSoFar(now);
  const byTime = "{ datetime_geq: $from, datetime_leq: $to }";
  const problems: string[] = [];
  const usage: Reading["usage"] = {
    requests: null,
    cpuMs: null,
    storageBytes: null,
    classA: null,
    classB: null,
    emails: null,
  };
  const estimated: string[] = [];

  const workers = await dataset(
    fetch,
    keys,
    "workersInvocationsAdaptive",
    byTime,
    "sum { requests } quantiles { cpuTimeP50 }",
    range,
  );
  if (!workers.ok && workers.why === "refused") return { ok: false, reason: REFUSED };
  if (!workers.ok && workers.why === "unreachable") return { ok: false, reason: UNREACHABLE };
  if (workers.ok) {
    usage.requests = sumOf(workers.rows, "sum", "requests") ?? 0;
    // CPU time from each group's middle value (in microseconds) and its requests: an estimate, said as one.
    let cpu: number | null = null;
    for (const r of workers.rows) {
      const n = num(at(r, "sum", "requests"));
      const p50 = num(at(r, "quantiles", "cpuTimeP50"));
      if (n !== null && p50 !== null) cpu = (cpu ?? 0) + (n * p50) / 1000;
    }
    usage.cpuMs = cpu === null ? null : Math.round(cpu);
    if (cpu !== null) estimated.push("cpuMs");
  } else
    problems.push(
      workers.why === "denied"
        ? NO_ANALYTICS
        : "Cloudflare's figures for pages served couldn't be read just now.",
    );

  const storage = await dataset(
    fetch,
    keys,
    "r2StorageAdaptiveGroups",
    byTime,
    "max { payloadSize metadataSize } dimensions { bucketName }",
    range,
  );
  if (storage.ok)
    usage.storageBytes = storage.rows.reduce<number>(
      (t, r) => t + (num(at(r, "max", "payloadSize")) ?? 0) + (num(at(r, "max", "metadataSize")) ?? 0),
      0,
    );
  else if (storage.why !== "denied" || workers.ok)
    problems.push("Cloudflare's figure for file storage couldn't be read just now.");

  const ops = await dataset(
    fetch,
    keys,
    "r2OperationsAdaptiveGroups",
    byTime,
    "sum { requests } dimensions { actionType }",
    range,
  );
  if (ops.ok) {
    let a = 0;
    let b = 0;
    for (const r of ops.rows) {
      const type = String(at(r, "dimensions", "actionType") ?? "");
      const n = num(at(r, "sum", "requests")) ?? 0;
      if (R2_CLASS_A.includes(type)) a += n;
      else if (R2_CLASS_B.includes(type)) b += n;
    }
    usage.classA = a;
    usage.classB = b;
  } else if (ops.why !== "denied" || workers.ok)
    problems.push("Cloudflare's figures for file operations couldn't be read just now.");

  const emails = await dataset(
    fetch,
    keys,
    "emailSendingAdaptiveGroups",
    "{ date_geq: $fromDate, date_leq: $toDate }",
    "count",
    range,
  );
  if (emails.ok) usage.emails = sumOf(emails.rows, "count") ?? 0;
  else problems.push(NO_EMAILS);

  // The plan, from the account's subscriptions (Billing: Read).
  let plan: string | null = null;
  const subs = await rest(fetch, keys, `/accounts/${keys.accountId}/subscriptions`);
  if (subs.ok) plan = workersPlan(subs.result) ?? "Workers plan";
  else plan = "Workers plan";

  // Cloudflare's own charges for the billing period so far (Billing: Read; early access).
  let charges: Reading["charges"] = null;
  const billing = await rest(fetch, keys, `/accounts/${keys.accountId}/billable-usage`);
  const billed = billing.ok ? billedFrom(billing.result) : null;
  if (billed)
    charges = {
      extra: billed.amount,
      plan: CLOUDFLARE.plan.price,
      currency: billed.currency,
      source: "provider",
    };
  else if (!billing.ok && (billing.why === "denied" || billing.why === "refused")) problems.push(NO_BILLING);
  else problems.push(BILLING_UNAVAILABLE);

  const nothing = Object.values(usage).every((v) => v === null) && !charges;
  if (nothing) return { ok: false, reason: problems[0] ?? "Nothing could be read from Cloudflare just now." };
  return { ok: true, reading: { plan, usage, estimated, charges, invoices: [], problems } };
}

/** What Check keys says about a Cloudflare token: whether it works, what it lacks, and whether it can change things. */
export async function checkCloudflare(
  keys: CloudflareKeys,
  options: { fetch: Fetch; now: Date },
): Promise<{ state: "working" | "partly" | "refused"; lines: string[] }> {
  const { fetch } = options;
  // The token itself: a user's token, or one the account owns.
  let verify = await rest(fetch, keys, "/user/tokens/verify");
  if (!verify.ok && (verify.why === "refused" || verify.why === "denied" || verify.why === "missing"))
    verify = await rest(fetch, keys, `/accounts/${keys.accountId}/tokens/verify`);
  if (!verify.ok) return { state: "refused", lines: [verify.why === "unreachable" ? UNREACHABLE : REFUSED] };
  const status = at(verify.result, "status");
  if (typeof status === "string" && status !== "active")
    return {
      state: "refused",
      lines: [
        `Cloudflare says this token is ${status}, so it can't read anything. Make a new one and enter it.`,
      ],
    };

  // A token that can change things is refused, where Cloudflare lets the token read its own permissions.
  const id = at(verify.result, "id");
  if (typeof id === "string" && /^[0-9a-f]{32}$/i.test(id)) {
    const own = await rest(fetch, keys, `/user/tokens/${id}`);
    const writes = own.ok ? writingPermissions(own.result) : [];
    if (writes.length)
      return {
        state: "refused",
        lines: [
          `This token can change things in your Cloudflare account (${writes.join(", ")}). Make a token with read permissions only: Account Analytics: Read and Billing: Read.`,
        ],
      };
  }

  const lines: string[] = [];
  const range = monthSoFar(options.now);
  const workers = await dataset(
    fetch,
    keys,
    "workersInvocationsAdaptive",
    "{ datetime_geq: $from, datetime_leq: $to }",
    "sum { requests }",
    range,
  );
  if (!workers.ok && workers.why === "unreachable") return { state: "refused", lines: [UNREACHABLE] };
  if (!workers.ok && workers.why === "refused") return { state: "refused", lines: [REFUSED] };
  if (!workers.ok && workers.why === "denied")
    return {
      state: "refused",
      lines: [NO_ANALYTICS, "Check the account ID too: it is in the address of your Cloudflare dashboard."],
    };
  if (!workers.ok)
    lines.push("Cloudflare's analytics didn't answer as expected just now; try again in a few minutes.");

  const billing = await rest(fetch, keys, `/accounts/${keys.accountId}/billable-usage`);
  if (!billing.ok && (billing.why === "denied" || billing.why === "refused")) lines.push(NO_BILLING);
  else if (!billing.ok) lines.push(BILLING_UNAVAILABLE);

  if (lines.length === 0) return { state: "working", lines: ["Working: reads usage and charges."] };
  return { state: "partly", lines: worksBut(lines) };
}

/** The permission groups of a token's policies that can change things, by their names ("Workers Scripts Write"). */
export function writingPermissions(result: unknown): string[] {
  const out: string[] = [];
  const policies = at(result, "policies");
  if (!Array.isArray(policies)) return out;
  for (const p of policies) {
    if (at(p, "effect") === "deny") continue;
    const groups = at(p, "permission_groups");
    if (!Array.isArray(groups)) continue;
    for (const g of groups) {
      const name = at(g, "name");
      if (typeof name === "string" && /\b(write|edit)\b/i.test(name) && !out.includes(name)) out.push(name);
    }
  }
  return out;
}
