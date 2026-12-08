import { ask, at, num, testBase, worksBut } from "./call";
import type { Fetch, Invoice, PlanetScaleKeys, Reading, ReadResult } from "./config";

/**
 * Reading the organisation's PlanetScale database (decision 62), with a service token
 * (planetscale.com/docs/api): the database's size from its branch (read_branch), its storage and data sent out
 * from the branch's metrics (read_branch), and the organisation's finished invoices with their lines
 * (read_invoices). PlanetScale gives no figure for the month so far, so this month's cost is worked out from the
 * published price (Our estimate) until its invoice is issued. The fetch is given, so the tests use recorded answers.
 *
 * Field names checked against PlanetScale's API reference on 30 November 2026. Not confirmed there, and so read
 * defensively: which storage series is the database's own (the largest of those named for storage is taken),
 * whether egress_bytes is a count for each interval or a rate (taken as a count and added up), and whether an
 * invoice's total is in dollars (taken as dollars, as it is a decimal string).
 */

export const PLANETSCALE_API = "https://api.planetscale.com/v1";

export function planetscaleBase(): string {
  const test = testBase();
  return test ? `${test}/planetscale/v1` : PLANETSCALE_API;
}

/**
 * A service token, as PlanetScale takes it: "id:token" for a token with an ID (shown on the token's page in
 * PlanetScale, beside ID), and a bearer token for one that is a single value.
 */
const headers = (keys: PlanetScaleKeys) => ({
  authorization: keys.tokenId ? `${keys.tokenId}:${keys.token}` : `Bearer ${keys.token}`,
  accept: "application/json",
});

export const PS_REFUSED =
  "PlanetScale didn't accept the service token. Check that the token and its ID were copied in full and that it hasn't been deleted, then enter them again.";
/** Refused with no ID: most tokens need theirs. */
export const PS_NEEDS_ID =
  "PlanetScale didn't accept the service token on its own. Enter the token's ID in Service token ID: it is shown on the token's page in PlanetScale, beside ID.";
const refusedWords = (keys: PlanetScaleKeys) => (keys.tokenId ? PS_REFUSED : PS_NEEDS_ID);
export const PS_UNREACHABLE =
  "PlanetScale couldn't be reached just now. It may be a short break in PlanetScale's service or in this site's connection; the site tries again tomorrow.";
export const NO_BRANCH =
  "This token can't read the database: give it read_branch for the database, or its size and use can't be read.";
export const NO_INVOICES =
  "This token can't read invoices, so past months show as Our estimate: add read_invoices to the token for last month's actual bill.";

const enc = encodeURIComponent;

/** "PS_5" or "PS-5" as PlanetScale names a size, as people say it: "PS-5". Null for a name it doesn't recognise. */
export function sizeName(cluster: unknown): string | null {
  if (typeof cluster !== "string") return null;
  const m = /PS[-_]?(\d+)/i.exec(cluster);
  return m ? `PS-${m[1]}` : cluster.trim() || null;
}

/** A month's invoices, newest first, with each total in dollars. */
export function invoicesFrom(body: unknown): Invoice[] {
  const data = at(body, "data");
  if (!Array.isArray(data)) return [];
  const out: Invoice[] = [];
  for (const d of data) {
    const total = num(at(d, "total"));
    const start = at(d, "billing_period_start");
    if (total === null || typeof start !== "string" || !/^\d{4}-\d{2}/.test(start)) continue;
    out.push({ month: start.slice(0, 7), total: Math.round(total * 100) / 100, plan: null, extra: null });
  }
  return out.sort((a, b) => b.month.localeCompare(a.month));
}

/**
 * A bill's lines for one database split into its plan and its extra use (storage and data beyond the plan). The
 * bill itself covers every database in the organisation, so only lines that name this database count; lines that
 * name no database give null, as this database's share can't be told from them.
 */
export function splitLines(body: unknown, database: string): { plan: number; extra: number } | null {
  const data = at(body, "data");
  if (!Array.isArray(data)) return null;
  let plan = 0;
  let extra = 0;
  let any = false;
  for (const l of data) {
    if (at(l, "database_name") !== database) continue;
    const amount = num(at(l, "subtotal"));
    if (amount === null) continue;
    any = true;
    const what = `${at(l, "metric_name") ?? ""} ${at(l, "description") ?? ""}`;
    if (/storage|egress|transfer|bandwidth|backup|data sent/i.test(what)) extra += amount;
    else plan += amount;
  }
  return any ? { plan: Math.round(plan * 100) / 100, extra: Math.round(extra * 100) / 100 } : null;
}

/** The latest value of the storage series and the data sent out added up, from a metrics answer. */
export function metricsFrom(body: unknown): { storageBytes: number | null; egressBytes: number | null } {
  const series = at(body, "series");
  if (!Array.isArray(series)) return { storageBytes: null, egressBytes: null };
  let storage: number | null = null;
  let egress: number | null = null;
  for (const s of series) {
    const metric = String(at(s, "metric") ?? "");
    const points = at(s, "points");
    if (!Array.isArray(points)) continue;
    const values = points
      .map((p) => (Array.isArray(p) ? num(p[1]) : null))
      .filter((v): v is number => v !== null);
    if (values.length === 0) continue;
    if (/storage/i.test(metric)) storage = Math.max(storage ?? 0, values.at(-1) ?? 0);
    else if (/^egress_bytes$/i.test(metric)) egress = (egress ?? 0) + values.reduce((a, b) => a + b, 0);
  }
  return { storageBytes: storage, egressBytes: egress };
}

export async function readPlanetScale(
  keys: PlanetScaleKeys,
  options: { fetch: Fetch; now: Date },
): Promise<ReadResult> {
  const { fetch, now } = options;
  const base = `${planetscaleBase()}/organizations/${enc(keys.organisation)}`;
  const branchPath = `${base}/databases/${enc(keys.database)}/branches/${enc(keys.branch)}`;
  const problems: string[] = [];
  const usage: Reading["usage"] = { storageBytes: null, egressBytes: null, arm: null };
  let plan: string | null = null;

  const branch = await ask(fetch, branchPath, { headers: headers(keys) });
  if (branch.kind === "refused") return { ok: false, reason: refusedWords(keys) };
  if (branch.kind === "unreachable") return { ok: false, reason: PS_UNREACHABLE };
  if (branch.kind === "ok") {
    const cluster = at(branch.body, "cluster_name");
    plan = sizeName(cluster);
    usage.arm = typeof cluster === "string" && /arm/i.test(cluster) ? 1 : 0;
  } else if (branch.kind === "denied") problems.push(NO_BRANCH);
  else if (branch.kind === "missing")
    problems.push(
      `PlanetScale has no branch ${keys.branch} of a database ${keys.database} in the organisation ${keys.organisation}. Check the three names on the Hosting costs page.`,
    );
  else problems.push("PlanetScale's details of the database couldn't be read just now.");

  if (branch.kind === "ok") {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const q = new URLSearchParams({
      metrics: "planetscale_storage_usage_bytes,egress_bytes",
      from,
      to: now.toISOString(),
    });
    const metrics = await ask(fetch, `${branchPath}/metrics?${q}`, { headers: headers(keys) });
    if (metrics.kind === "ok") Object.assign(usage, metricsFrom(metrics.body));
    else problems.push("PlanetScale's figures for storage and data sent out couldn't be read just now.");
  }

  let invoices: Invoice[] = [];
  const list = await ask(fetch, `${base}/invoices`, { headers: headers(keys) });
  if (list.kind === "ok") {
    invoices = invoicesFrom(list.body);
    const latest = invoices[0];
    const id = Array.isArray(at(list.body, "data"))
      ? (at(list.body, "data") as unknown[]).find((d) =>
          String(at(d, "billing_period_start") ?? "").startsWith(latest?.month ?? "-"),
        )
      : undefined;
    const invoiceId = at(id, "id");
    if (latest && typeof invoiceId === "string") {
      const lines = await ask(fetch, `${base}/invoices/${enc(invoiceId)}/line-items`, {
        headers: headers(keys),
      });
      const split = lines.kind === "ok" ? splitLines(lines.body, keys.database) : null;
      if (split) Object.assign(latest, split);
    }
  } else if (list.kind === "denied" || list.kind === "refused") problems.push(NO_INVOICES);
  else
    problems.push("PlanetScale's invoices couldn't be read just now, so past months show as Our estimate.");

  if (!plan && usage.storageBytes === null && invoices.length === 0)
    return { ok: false, reason: problems[0] ?? "Nothing could be read from PlanetScale just now." };
  return { ok: true, reading: { plan, usage, estimated: [], charges: null, invoices, problems } };
}

/** What Check keys says about PlanetScale's details: whether they work, and what the token lacks. */
export async function checkPlanetScale(
  keys: PlanetScaleKeys,
  options: { fetch: Fetch },
): Promise<{ state: "working" | "partly" | "refused"; lines: string[] }> {
  const { fetch } = options;
  const base = `${planetscaleBase()}/organizations/${enc(keys.organisation)}`;
  const branch = await ask(fetch, `${base}/databases/${enc(keys.database)}/branches/${enc(keys.branch)}`, {
    headers: headers(keys),
  });
  if (branch.kind === "refused") return { state: "refused", lines: [refusedWords(keys)] };
  if (branch.kind === "unreachable") return { state: "refused", lines: [PS_UNREACHABLE] };
  if (branch.kind === "denied") return { state: "refused", lines: [NO_BRANCH] };
  if (branch.kind === "missing")
    return {
      state: "refused",
      lines: [
        `PlanetScale has no branch ${keys.branch} of a database ${keys.database} in the organisation ${keys.organisation}. Check the three names.`,
      ],
    };
  if (branch.kind !== "ok")
    return {
      state: "refused",
      lines: ["PlanetScale didn't answer as expected just now; try again in a few minutes."],
    };
  const invoices = await ask(fetch, `${base}/invoices`, { headers: headers(keys) });
  if (invoices.kind === "denied" || invoices.kind === "refused")
    return {
      state: "partly",
      lines: worksBut([
        "This token can't read invoices: add read_invoices to the token for last month's actual bill.",
      ]),
    };
  if (invoices.kind !== "ok")
    return {
      state: "partly",
      lines: worksBut(["PlanetScale's invoices didn't answer just now; try again in a few minutes."]),
    };
  return { state: "working", lines: ["Working: reads the database's size, use and invoices."] };
}
