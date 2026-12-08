import { eq, inArray } from "drizzle-orm";
import type { Course, PackageHolds } from "~/config/course-model";
import { loadSettings } from "~/config/store.server";
import { auditEvents, scormPackages } from "~/db/schema";
import type { Database } from "~/server/db";
import { packageKey } from "~/server/scorm.server";
import type { Storage } from "~/server/storage/types";
import type { Finding } from "./findings";
import { checkPackage } from "./package-check";

/** The checks on uploaded packages, and holding back courses whose packages fail them (docs/features/package-checks.md). */

export type StoredChecks = {
  findings: Finding[];
  passed: number;
  total: number;
  checkedAt: string;
  run?: StoredRun;
};
export type Accepted = { by: string; name: string; reason: string; at: string };

const READABLE = /\.(x?html?|css|svg)$/i;
const MAX_FILES = 400;

async function bytesOf(storage: Storage, key: string): Promise<Uint8Array | null> {
  const f = await storage.get(key);
  if (!f) return null;
  return new Uint8Array(await new Response(f.body).arrayBuffer());
}

/** The finding for pages, styles or SVGs that could not be read: missing from storage, or past the first MAX_FILES. */
function uncheckedFinding(count: number, missing: string[]): Finding {
  return {
    category: "SCORM",
    title: `${count} file${count === 1 ? "" : "s"} in the package could not be checked`,
    where: missing.length
      ? missing.slice(0, 5).join(", ")
      : `everything after the first ${MAX_FILES} pages, styles and images`,
    why: "The site holds back what it could not check rather than count it as passing, since a problem there would reach learners unseen.",
    fix: `Upload the package again. If it has more than ${MAX_FILES} pages, style sheets and SVG images, split it into smaller packages in the tool that made it.`,
  };
}

/** Reads a package's pages, styles and SVGs from storage, checks them and keeps the result with the package. */
export async function runPackageChecks(
  db: Database,
  storage: Storage,
  packageId: string,
): Promise<StoredChecks | null> {
  const [pkg] = await db.select().from(scormPackages).where(eq(scormPackages.id, packageId));
  if (!pkg) return null;
  const readable = (pkg.files as { path: string; size: number }[])
    .map((f) => f.path)
    .filter((p) => READABLE.test(p));
  const paths = readable.slice(0, MAX_FILES);
  const files = new Map<string, Uint8Array>();
  const missing: string[] = [];
  for (const p of paths) {
    const b = await bytesOf(storage, packageKey(packageId, p));
    if (b) files.set(p, b);
    else missing.push(p);
  }
  const r = checkPackage(files);
  // What could not be read is a finding, never a pass (security review M7).
  const unread = missing.length + (readable.length - paths.length);
  if (unread > 0) {
    r.findings.push(uncheckedFinding(unread, missing));
    r.total += 1;
    r.passed = Math.max(0, r.total - r.findings.length);
  }
  const checks: StoredChecks = { ...r, checkedAt: new Date().toISOString() };
  await db.update(scormPackages).set({ checks }).where(eq(scormPackages.id, packageId));
  return checks;
}

const packageIdsIn = (doc: Course) =>
  doc.modules.flatMap((m) =>
    m.items.flatMap((i) =>
      i.kind === "scorm" && "packageId" in i && i.packageId ? [i.packageId as string] : [],
    ),
  );

/**
 * Why a course can't go to review or be published yet, if its packages failed their checks and the site holds such
 * packages back (setting `courseKit.blockOnFailure`, app/config/package-checks.ts); null when it may.
 */
export async function heldBack(db: Database, doc: Course, siteName?: string): Promise<string | null> {
  return heldBackWords(await packageHolds(db, doc, siteName));
}

/**
 * Each of the course's packages that holds it back, by id (`PackageHolds`, app/config/course-model.ts): the one list
 * the send step, Checks and Ready to send all read. Empty when the site does not hold courses back.
 */
export async function packageHolds(db: Database, doc: Course, siteName?: string): Promise<PackageHolds> {
  if (!(await loadSettings(db, siteName)).courseKit.blockOnFailure) return {};
  const ids = [...new Set(packageIdsIn(doc))];
  if (ids.length === 0) return {};
  const rows = await db
    .select({
      id: scormPackages.id,
      checks: scormPackages.checks,
      accepted: scormPackages.checksAccepted,
    })
    .from(scormPackages)
    .where(inArray(scormPackages.id, ids));
  const holds: PackageHolds = {};
  for (const id of ids) {
    const row = rows.find((r) => r.id === id);
    const checks = row?.checks as StoredChecks | null | undefined;
    // A package whose checks never ran, or did not finish, is held back like one that failed them (security review
    // M7): until it has been checked, nobody knows it passes.
    if (!row) holds[id] = "missing";
    else if (row.accepted) continue;
    else if (!checks?.checkedAt) holds[id] = "unchecked";
    else if (checks.findings.length > 0) holds[id] = checks.findings.length;
  }
  return holds;
}

/** The send step's own words for what holds a course back, or null when nothing does. */
export function heldBackWords(holds: PackageHolds): string | null {
  const all = Object.values(holds);
  if (all.includes("missing"))
    return "A SCORM package the course uses could not be found, so it cannot be checked. Upload it again on the course home.";
  const unchecked = all.filter((h) => h === "unchecked").length;
  if (unchecked > 0)
    return `The course's SCORM package${unchecked === 1 ? " has" : "s have"} not been checked yet. Upload ${unchecked === 1 ? "it" : "them"} again so the checks run, or an administrator can record why an exception is accepted.`;
  const failing = all.filter((h): h is number => typeof h === "number");
  if (failing.length === 0) return null;
  const n = failing.reduce((t, x) => t + x, 0);
  return `The course's SCORM package${failing.length === 1 ? "" : "s"} failed ${n} check${n === 1 ? "" : "s"}. Open the package's checks on the course home to see what to fix, or an administrator can record why an exception is accepted.`;
}

/** An administrator records why a package's failed checks are accepted. */
export async function acceptChecks(
  db: Database,
  actor: { id: string; name: string },
  packageId: string,
  reason: string,
): Promise<{ ok: boolean; message: string }> {
  const why = reason.trim().slice(0, 1000);
  if (why.length < 10) return { ok: false, message: "Enter the reason for the exception, in a sentence." };
  const [pkg] = await db.select().from(scormPackages).where(eq(scormPackages.id, packageId));
  if (!pkg) return { ok: false, message: "That package doesn't exist." };
  const accepted: Accepted = { by: actor.id, name: actor.name, reason: why, at: new Date().toISOString() };
  await db.update(scormPackages).set({ checksAccepted: accepted }).where(eq(scormPackages.id, packageId));
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: "person",
    action: "course.package-checks-accepted",
    target: pkg.title,
    details: { packageId, reason: why, findings: (pkg.checks as StoredChecks | null)?.findings.length ?? 0 },
  });
  return { ok: true, message: "Exception recorded. The course can now go to review and be published." };
}

/** What a test run of a package saw (the package's own reports, as the person's browser received them). */
export type TestRun = {
  reported: boolean;
  completion: string;
  success: string;
  score: number | null;
  location: string;
  terminated: boolean;
  refused: { element: string; code: number; value: string }[];
};
export type StoredRun = TestRun & { by: string; name: string; at: string };

const TEST_RUN_CHECKS = 2;

/** Reads a test run sent from the Package checks page, keeping only what it should hold. */
export function readTestRun(raw: unknown): TestRun | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown, max = 40) => String(v ?? "").slice(0, max);
  const refused = Array.isArray(r.refused)
    ? r.refused.slice(0, 50).map((x) => {
        const o = (x ?? {}) as Record<string, unknown>;
        return { element: text(o.element, 255), code: Number(o.code) || 0, value: text(o.value, 255) };
      })
    : [];
  const score = r.score === null || r.score === undefined || r.score === "" ? null : Number(r.score);
  return {
    reported: r.reported === true,
    completion: text(r.completion),
    success: text(r.success),
    score: score !== null && Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : null,
    location: text(r.location, 255),
    terminated: r.terminated === true,
    refused,
  };
}

/** Findings from a test run: a package that reported nothing, or values the site refused. */
export function testRunFindings(run: TestRun, path: string): Finding[] {
  const out: Finding[] = [];
  if (!run.reported)
    out.push({
      category: "SCORM",
      title: "The package didn't report anything during the test run",
      where: `${path} · test run`,
      why: "The site records progress only from what the package reports, so learners' progress and completion would be lost.",
      fix: "Run it again and go through a few screens; if it still reports nothing, export it again from the tool that made it with tracking turned on (as SCORM 1.2 or 2004), then upload it again.",
      rule: "test-run",
    });
  if (run.refused.length)
    out.push({
      category: "SCORM",
      title: `The site refused ${run.refused.length} value${run.refused.length === 1 ? "" : "s"} the package reported`,
      where: run.refused
        .slice(0, 5)
        .map((r) => `${r.element} = "${r.value}" (error ${r.code})`)
        .join("; "),
      why: "Values the SCORM standard doesn't allow are not recorded, so part of the learner's progress or score would be missing.",
      fix: "Check the export settings in the tool that made the package (the SCORM version, and how it reports completion and score), export it again and run another test run. If it keeps happening, the tool's makers can say which setting sends these values.",
      rule: "test-run",
    });
  return out;
}

/** Keeps a test run with the package, replacing the last run's findings with this one's. */
export async function recordTestRun(
  db: Database,
  actor: { id: string; name: string },
  packageId: string,
  run: TestRun,
): Promise<{ ok: boolean; message: string }> {
  const [pkg] = await db.select().from(scormPackages).where(eq(scormPackages.id, packageId));
  if (!pkg) return { ok: false, message: "That package doesn't exist." };
  const prev = pkg.checks as (StoredChecks & { run?: StoredRun }) | null;
  const base = (prev?.findings ?? []).filter((f) => f.rule !== "test-run");
  const baseTotal = (prev?.total ?? 0) - (prev?.run ? TEST_RUN_CHECKS : 0);
  const findings = [...base, ...testRunFindings(run, pkg.title)];
  const total = baseTotal + TEST_RUN_CHECKS;
  const stored: StoredRun = { ...run, by: actor.id, name: actor.name, at: new Date().toISOString() };
  const checks = {
    findings,
    passed: Math.max(0, total - findings.length),
    total,
    checkedAt: prev?.checkedAt ?? stored.at,
    run: stored,
  };
  await db.update(scormPackages).set({ checks }).where(eq(scormPackages.id, packageId));
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: "person",
    action: "course.package-test-run",
    target: pkg.title,
    details: { packageId, reported: run.reported, refused: run.refused.length, terminated: run.terminated },
  });
  const problems = findings.length - base.length;
  return {
    ok: true,
    message:
      problems === 0
        ? "Test run recorded: the package reported to the site with nothing refused."
        : `Test run recorded, with ${problems} problem${problems === 1 ? "" : "s"} to fix, listed below.`,
  };
}
