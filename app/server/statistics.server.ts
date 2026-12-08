/**
 * Install statistics (decision 32, docs/statistics.md): once a week, once an administrator has confirmed the choices
 * on the Install statistics page, the site sends Kanati a short report of counts and versions. The report holds only
 * the fields on the public list; sizes are bands, never exact counts; names are plain words. The preview on the page
 * and the report sent are the same text, made by `reportText`. The check for new versions (updates.server.ts) is
 * separate and carries nothing about the site.
 */

import { eq, sql } from "drizzle-orm";
import type { Settings } from "~/config/model";
import {
  band,
  type Hosting,
  isPlainName,
  type SiteReport,
  STATISTICS_URL,
  type StatisticsSettings,
  statisticsOffByHosting,
} from "~/config/statistics";
import { type Actor, applyChange, loadSettings } from "~/config/store.server";
import { siteState } from "~/db/schema";
import { builtAddons } from "~/server/addons/built.server";
import { publishedCheck } from "~/server/addons/published.server";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { clearSamples, readSamples, within } from "~/server/statistics-samples.server";
import pkg from "../../package.json";

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const SENT = "statistics.sent";
/** How many reports the list of reports sent keeps. */
const KEEP = 12;

/** What the site's hosting says about statistics: set by the entry point from its environment. */
export interface StatisticsHost {
  /** KANATI_STATISTICS=off: nothing is sent, whatever the settings say. */
  off: boolean;
  /** Where reports go: KANATI_STATISTICS_URL, or Kanati's own service. */
  url: string;
  hosting: Hosting;
}

/** The hosting's settings, from the environment: KANATI_STATISTICS and KANATI_STATISTICS_URL. */
export const statisticsHost = (
  env: { KANATI_STATISTICS?: string | undefined; KANATI_STATISTICS_URL?: string | undefined },
  hosting: Hosting,
): StatisticsHost => ({
  off: statisticsOffByHosting(env.KANATI_STATISTICS),
  url: env.KANATI_STATISTICS_URL?.trim() || STATISTICS_URL,
  hosting,
});

/** One report the site tried to send, with exactly what it sent. */
export interface SentReport {
  at: string;
  /** Sent: Kanati's service took it. Refused: it answered with a fault. Failed: it could not be reached. */
  outcome: "sent" | "refused" | "failed";
  status: number | null;
  body: string;
}

/** The product version as the report gives it: a released version, or the version a development build is of. */
export function productVersion(appVersion: string): string {
  if (appVersion && appVersion !== "dev" && isPlainName(appVersion, 40)) return appVersion;
  return `${pkg.version}-dev`;
}

const newInstallNumber = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

const SYSTEM: Actor = { id: null, kind: "system" };

/** The install number, made the first time the site needs one; making it is in the change history. */
export async function ensureInstallNumber(db: Database, siteName?: string): Promise<StatisticsSettings> {
  const s = (await loadSettings(db, siteName)).statistics;
  if (s.install) return s;
  const next = { ...s, install: newInstallNumber() };
  await applyChange(db, SYSTEM, "statistics", next, { siteName });
  return (await loadSettings(db, siteName)).statistics;
}

/** A new random install number, used from the next report on. */
export function resetInstallNumber(db: Database, actor: Actor, siteName?: string) {
  return loadSettings(db, siteName).then((all) =>
    applyChange(db, actor, "statistics", { ...all.statistics, install: newInstallNumber() }, { siteName }),
  );
}

/**
 * Saves the two switches and marks the choices as confirmed: the set-up step, before which nothing is sent.
 * Switching Share more off starts its figures again.
 */
export async function saveStatisticsChoices(
  db: Database,
  actor: Actor,
  choices: { on: boolean; more: boolean },
  siteName?: string,
) {
  const s = await ensureInstallNumber(db, siteName);
  const r = await applyChange(db, actor, "statistics", { ...s, ...choices, confirmed: true }, { siteName });
  if (r.ok && (!choices.on || !choices.more)) await clearSamples(db);
  return r;
}

async function count(db: Database, query: ReturnType<typeof sql>) {
  const { rows } = await db.execute(query);
  return Number((rows[0] as { n?: unknown } | undefined)?.n ?? 0);
}

/** The features switched on, by plain name (the list is on the public page, docs/statistics.md). */
export function featuresOf(s: Settings, ownAddons: boolean): string[] {
  const on: [string, boolean][] = [
    ["update-check", s.site.updateCheck],
    ["self-sign-up", s.sessions.selfSignUp],
    ["one-group-each", s.groupRules.membership === "single"],
    ["group-leads-manage", s.groupManagers.leadsManage],
    ["profile-fields", s.profileFields.fields.length > 0],
    ["own-user-types", s.userTypes.custom.length > 0],
    ["claude-connect", s.claude.on],
    ["ai", s.ai.on],
    ["demo-site", s.demo.on],
    ["package-hold", s.courseKit.blockOnFailure],
    ["help-requests", s.help.requestsOn],
    ["first-visit-tour", s.help.tourOn],
    ["starter-courses", s.help.startersOn],
    ["support-phone", s.help.phoneOn],
    ["live-chat", s.help.chatOn],
    ["forum", s.help.forumOn],
    ["own-skins", s.skin.custom.length > 0],
    ["own-addons", ownAddons],
  ];
  return on.filter(([, yes]) => yes).map(([name]) => name);
}

/**
 * The next report, as it would be sent now. Add-ons are named only when Kanati publishes them (their names are
 * public already); an organisation's own add-ons are counted only as the feature "own-addons", since their names
 * could say whose site it is.
 */
export async function buildReport(
  db: Database,
  host: Pick<StatisticsHost, "hosting">,
  appVersion: string,
  siteName?: string,
): Promise<SiteReport> {
  const settings = await loadSettings(db, siteName);
  const s = settings.statistics;
  const learners = await count(
    db,
    sql`select count(*)::int as n from "user" where coalesce(role, 'learner') = 'learner'`,
  );
  const courses = await count(
    db,
    sql`select count(*)::int as n from courses where is_template = false and archived_at is null`,
  );
  const groups = await count(db, sql`select count(*)::int as n from groups`);
  const published = new Set((await publishedCheck(db))?.list?.addons.map((a) => a.id) ?? []);
  const switchedOn = new Set(settings.addons.on);
  const addons: SiteReport["addons"] = [];
  let ownAddons = false;
  for (const a of builtAddons()) {
    const { id, version } = a.description;
    if (!switchedOn.has(id)) continue;
    const name = id.replace("/", ".");
    if ((published.has(id) || id.startsWith("kanati/")) && isPlainName(name)) addons.push({ name, version });
    else ownAddons = true;
  }
  addons.sort((x, y) => x.name.localeCompare(y.name));
  const report: SiteReport = {
    report: 1,
    install: s.install,
    version: productVersion(appVersion),
    hosting: host.hosting,
    database: "postgres",
    learners: band(learners),
    courses: band(courses),
    groups: band(groups),
    features: featuresOf(settings, ownAddons),
    addons,
  };
  if (s.more) {
    const samples = await readSamples(db);
    const more: NonNullable<SiteReport["more"]> = { errors: {} };
    const total = samples?.times.reduce((a, b) => a + b, 0) ?? 0;
    if (samples && total > 0)
      more.responseMs = { p50: within(samples.times, 0.5), p95: within(samples.times, 0.95) };
    for (const [kind, n] of Object.entries(samples?.errors ?? {}).sort(([a], [b]) => a.localeCompare(b)))
      if (isPlainName(kind, 40)) more.errors[kind] = n;
    report.more = more;
  }
  return report;
}

/** The report's text: exactly what is shown in "See exactly what is sent" and exactly what is sent. */
export const reportText = (report: SiteReport) => JSON.stringify(report);

export async function sentReports(db: Database): Promise<SentReport[]> {
  const [row] = await db
    .select({ value: siteState.value })
    .from(siteState)
    .where(eq(siteState.key, SENT))
    .limit(1);
  return (row?.value as SentReport[] | undefined) ?? [];
}

async function keepSent(db: Database, entry: SentReport) {
  const value = [entry, ...(await sentReports(db))].slice(0, KEEP);
  await db
    .insert(siteState)
    .values({ key: SENT, value })
    .onConflictDoUpdate({ target: siteState.key, set: { value, updatedAt: sql`now()` } });
}

/** Why nothing is sent, in words, or null when the next report will go. */
export function statisticsWaiting(host: Pick<StatisticsHost, "off">, s: StatisticsSettings): string | null {
  if (host.off) return "The site's hosting has switched install statistics off, so nothing is sent.";
  if (!s.on) return "Install statistics are switched off, so nothing is sent.";
  if (!s.confirmed) return "Nothing is sent until you confirm these choices.";
  return null;
}

/**
 * When the next report is due: at once when none has gone (the first goes as the choices are confirmed), then a week
 * after each one sent, or a day after one that did not go.
 */
export function nextReportDue(sent: readonly SentReport[], now = new Date()): Date {
  const last = sent[0];
  if (!last) return now;
  return new Date(new Date(last.at).getTime() + (last.outcome === "sent" ? WEEK : DAY));
}

/**
 * The weekly report: what the scheduler calls once an hour. It sends only when the hosting allows it, statistics
 * are on, an administrator has confirmed the choices, and a week has passed since the last report (a day, after a
 * report that did not go). The request carries the report and nothing else: no cookies, no address of its own.
 */
export async function sendWeeklyReport(
  db: Database,
  host: StatisticsHost,
  appVersion: string,
  options: { siteName?: string; now?: Date; fetcher?: typeof fetch; force?: boolean } = {},
): Promise<SentReport | null> {
  if (host.off) return null;
  const now = options.now ?? new Date();
  const s = (await loadSettings(db, options.siteName)).statistics;
  if (!s.on || !s.confirmed || !s.install) return null;
  const sent = await sentReports(db);
  if (!options.force && nextReportDue(sent, now) > now) return null;
  const body = reportText(await buildReport(db, host, appVersion, options.siteName));
  const fetcher = options.fetcher ?? fetch;
  let entry: SentReport;
  try {
    const res = await fetcher(host.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    entry = { at: now.toISOString(), outcome: res.ok ? "sent" : "refused", status: res.status, body };
  } catch {
    entry = { at: now.toISOString(), outcome: "failed", status: null, body };
  }
  await keepSent(db, entry);
  // Share more's figures start again for the next week once they have gone.
  if (entry.outcome === "sent" && s.more) await clearSamples(db);
  return entry;
}

/** The weekly job, its faults kept out of the other jobs. */
export async function statisticsJob(
  db: Database,
  host: StatisticsHost,
  appVersion: string,
  siteName?: string,
) {
  try {
    await sendWeeklyReport(db, host, appVersion, { siteName });
  } catch (e) {
    logError("statistics.send", e);
  }
}
