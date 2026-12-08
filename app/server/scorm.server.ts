import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Item } from "~/config/course-model";
import {
  isSafePackagePath,
  PACKAGE_LIMITS,
  type PackageInfo,
  readStructure,
  structureFile,
} from "~/config/scorm-package";
import { type ScormData, summarise } from "~/config/scorm-runtime";
import type { Actor } from "~/config/store.server";
import { auditEvents, scormAttempts, scormPackageFiles, scormPackages } from "~/db/schema";
import type { Database } from "~/server/db";
import type { Storage } from "~/server/storage/types";
import { quotaProblem } from "~/server/upload-quota";

/**
 * SCORM packages and attempts (docs/features/courses.md, decision 0008). The browser unpacks the .zip
 * and sends the manifest and the list of files first; the server checks both, then accepts the files
 * in batches, and the package is ready only once every declared file has arrived.
 */

export type PackageRow = typeof scormPackages.$inferSelect;
export type AttemptRow = typeof scormAttempts.$inferSelect;
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
type ScormItem = Extract<Item, { kind: "scorm" }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const packageKey = (packageId: string, path: string) => `scorm/${packageId}/${path}`;

export interface StartUpload {
  fileName: string;
  manifest: string;
  files: { path: string; size: number }[];
}

/** Checks a package's manifest and file list and opens an upload for it. */
export async function startPackageUpload(
  db: Database,
  actor: Actor,
  courseId: string,
  input: StartUpload,
): Promise<Result<{ id: string; info: PackageInfo }>> {
  const files = Array.isArray(input.files) ? input.files : [];
  if (files.length === 0) return { ok: false, message: "The package has no files." };
  if (files.length > PACKAGE_LIMITS.files)
    return {
      ok: false,
      message: `The package has more than ${PACKAGE_LIMITS.files.toLocaleString("en-GB")} files.`,
    };
  const seen = new Set<string>();
  let total = 0;
  for (const f of files) {
    if (typeof f?.path !== "string" || !isSafePackagePath(f.path))
      return { ok: false, message: "The package contains a file with an unsafe name." };
    if (!Number.isInteger(f.size) || f.size < 0 || f.size > PACKAGE_LIMITS.fileBytes)
      return { ok: false, message: `"${f.path}" is larger than 50 MB.` };
    if (seen.has(f.path)) return { ok: false, message: "The package lists a file twice." };
    seen.add(f.path);
    total += f.size;
  }
  if (total > PACKAGE_LIMITS.totalBytes)
    return { ok: false, message: "The package is larger than 500 MB once unpacked." };
  // Within the person's and the site's upload quota (ASVS 12.1.3), before any file is received.
  const over = await quotaProblem(db, actor.id, { bytes: total, files: files.length });
  if (over) return { ok: false, message: over };
  const structure = structureFile(seen);
  if (!structure)
    return {
      ok: false,
      message:
        "This .zip is not a course package: it has no imsmanifest.xml (SCORM), cmi5.xml (cmi5) or tincan.xml (xAPI).",
    };
  if (typeof input.manifest !== "string" || input.manifest.length > 2_000_000)
    return { ok: false, message: "The package's manifest could not be read." };
  const read = readStructure(structure, input.manifest, seen);
  if (!read.ok) return { ok: false, message: read.reason };
  const { info } = read;
  const fileName = (
    String(input.fileName ?? "")
      .replace(/[^\w .()-]+/g, "_")
      .slice(0, 200) || "package.zip"
  ).trim();
  const [row] = await db
    .insert(scormPackages)
    .values({
      courseId,
      version: info.version,
      title: info.title,
      launch: info.launch,
      fileName,
      info,
      files: files.map((f) => ({ path: f.path, size: f.size })),
      fileCount: files.length,
      totalBytes: total,
      uploadedBy: actor.id,
    })
    .returning({ id: scormPackages.id });
  if (!row) throw new Error("The upload could not be started.");
  return { ok: true, id: row.id, info };
}

export async function getPackage(db: Database, id: string): Promise<PackageRow | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.select().from(scormPackages).where(eq(scormPackages.id, id)).limit(1);
  return row ?? null;
}

/** Stores one batch of a package's files. Each must be one the package declared, at its declared size. */
export async function receivePackageFiles(
  db: Database,
  storage: Storage,
  courseId: string,
  packageId: string,
  files: { path: string; bytes: Uint8Array }[],
): Promise<Result<{ received: number }>> {
  const pkg = await getPackage(db, packageId);
  if (!pkg || pkg.courseId !== courseId || pkg.state !== "uploading")
    return { ok: false, message: "This upload has finished or no longer exists. Start the upload again." };
  const declared = new Map((pkg.files as { path: string; size: number }[]).map((f) => [f.path, f.size]));
  for (const f of files) {
    if (declared.get(f.path) !== f.bytes.length)
      return {
        ok: false,
        message: `"${f.path}" is not the file the package listed. Start the upload again.`,
      };
  }
  for (const f of files)
    await storage.put(packageKey(packageId, f.path), f.bytes, "application/octet-stream");
  if (files.length)
    await db
      .insert(scormPackageFiles)
      .values(files.map((f) => ({ packageId, path: f.path, size: f.bytes.length })))
      .onConflictDoNothing();
  return { ok: true, received: files.length };
}

/** Marks a package ready once every declared file has arrived. */
export async function finishPackageUpload(
  db: Database,
  actor: Actor,
  courseId: string,
  packageId: string,
  courseTitle: string,
): Promise<Result<{ pkg: PackageRow }>> {
  const pkg = await getPackage(db, packageId);
  if (!pkg || pkg.courseId !== courseId) return { ok: false, message: "This upload no longer exists." };
  if (pkg.state === "ready") return { ok: true, pkg };
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(scormPackageFiles)
    .where(eq(scormPackageFiles.packageId, packageId));
  const missing = pkg.fileCount - (count?.n ?? 0);
  if (missing > 0)
    return {
      ok: false,
      message: `${missing} of the package's files did not arrive. Check the connection and upload it again.`,
    };
  const [ready] = await db
    .update(scormPackages)
    .set({ state: "ready", readyAt: new Date() })
    .where(eq(scormPackages.id, packageId))
    .returning();
  if (!ready) throw new Error("The package could not be saved.");
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "course.scorm-upload",
    target: courseTitle,
    details: { courseId, packageId, fileName: pkg.fileName, version: pkg.version, files: pkg.fileCount },
  });
  return { ok: true, pkg: ready };
}

/** Of these package ids, the ones that are not ready to use (unknown or still uploading). */
export async function unusablePackages(
  db: Database | Parameters<Parameters<Database["transaction"]>[0]>[0],
  ids: string[],
) {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (wanted.length === 0) return [];
  if (wanted.some((id) => !UUID.test(id))) return wanted;
  const rows = await db
    .select({ id: scormPackages.id })
    .from(scormPackages)
    .where(and(inArray(scormPackages.id, wanted), eq(scormPackages.state, "ready")));
  const ready = new Set(rows.map((r) => r.id));
  return wanted.filter((id) => !ready.has(id));
}

export async function packagesById(db: Database, ids: string[]): Promise<Map<string, PackageRow>> {
  const wanted = [...new Set(ids.filter((id) => UUID.test(id)))];
  if (wanted.length === 0) return new Map();
  const rows = await db.select().from(scormPackages).where(inArray(scormPackages.id, wanted));
  return new Map(rows.map((r) => [r.id, r]));
}

// ---- Attempts ----

/** Values a package may save: data model elements only, with sensible limits, so nothing else is stored. */
export function cleanData(input: unknown): ScormData | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: ScormData = {};
  let size = 0;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!/^(cmi|adl)\.[A-Za-z0-9_.{}=:-]{1,200}$/.test(k) || typeof v !== "string") return null;
    size += k.length + v.length;
    if (size > 1_000_000 || Object.keys(out).length >= 5_000) return null;
    out[k] = v;
  }
  return out;
}

export interface LaunchKey {
  courseId: string;
  itemId: string;
  userId: string;
  packageId: string;
  packageRev: number;
}

export type Launch =
  | { mode: "normal"; attempt: AttemptRow; entry: "ab-initio" | "resume" }
  | { mode: "review"; attempt: AttemptRow; entry: "" };

/**
 * Starts or resumes an attempt. An attempt left open (suspended, or closed before it finished) is resumed.
 * Otherwise a new attempt starts if `again` is asked for (or there is none yet) and the limit allows;
 * when no attempts are left, the last one opens for review and nothing is saved.
 */
export async function launchAttempt(
  db: Database,
  key: LaunchKey,
  options: { attempts: number | null; again: boolean; countFrom?: Date | null },
): Promise<Launch> {
  return db.transaction(async (tx) => {
    // One launch at a time per person and item, so two opened together share one attempt.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`scorm:${key.courseId}:${key.itemId}:${key.userId}`}))`,
    );
    const same = and(
      eq(scormAttempts.courseId, key.courseId),
      eq(scormAttempts.itemId, key.itemId),
      eq(scormAttempts.userId, key.userId),
      eq(scormAttempts.packageRev, key.packageRev),
    );
    const rows = await tx
      .select()
      .from(scormAttempts)
      .where(same)
      .orderBy(desc(scormAttempts.number))
      .for("update");
    // After a progress reset, only attempts started since count.
    const counted = options.countFrom ? rows.filter((r) => r.startedAt >= (options.countFrom as Date)) : rows;
    const open = counted.find((r) => r.endedAt === null);
    if (open) {
      // A session that closed without saying so is counted as finished time.
      const [resumed] = await tx
        .update(scormAttempts)
        .set({
          earlierSeconds: open.earlierSeconds + open.sessionSeconds,
          sessionSeconds: 0,
          packageId: key.packageId,
          updatedAt: new Date(),
        })
        .where(eq(scormAttempts.id, open.id))
        .returning();
      const data = (open.data ?? {}) as ScormData;
      return {
        mode: "normal",
        attempt: resumed ?? open,
        entry: Object.keys(data).length ? "resume" : "ab-initio",
      };
    }
    const last = counted[0];
    const left = options.attempts === null || counted.length < options.attempts;
    if (last && (!options.again || !left)) return { mode: "review", attempt: last, entry: "" };
    const [created] = await tx
      .insert(scormAttempts)
      .values({ ...key, number: (rows[0]?.number ?? 0) + 1, data: {} })
      .returning();
    if (!created) throw new Error("The attempt could not be started.");
    return { mode: "normal", attempt: created, entry: "ab-initio" };
  });
}

/** Saves what a package reports. An attempt ends when the package finishes it; otherwise it stays open to resume. */
export async function saveAttempt(
  db: Database,
  attemptId: string,
  userId: string,
  input: unknown,
  info: { terminated: boolean; version: "1.2" | "2004"; item: ScormItem; pkg: Pick<PackageRow, "info"> },
): Promise<Result<{ ended: boolean }>> {
  const data = cleanData(input);
  if (!data) return { ok: false, message: "The package sent something that could not be saved." };
  if (!UUID.test(attemptId)) return { ok: false, message: "This attempt no longer exists." };
  const pkgInfo = info.pkg.info as PackageInfo;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(scormAttempts)
      .where(and(eq(scormAttempts.id, attemptId), eq(scormAttempts.userId, userId)))
      .for("update");
    if (!row) return { ok: false as const, message: "This attempt no longer exists." };
    if (row.endedAt) return { ok: false as const, message: "This attempt has finished." };
    const s = summarise(info.version, data, {
      passMark: info.item.passMark,
      completionThreshold: pkgInfo.completionThreshold,
      masteryScore: pkgInfo.masteryScore,
    });
    const ended = info.terminated && !s.suspended;
    await tx
      .update(scormAttempts)
      .set({
        data,
        completion: s.completion,
        success: s.success,
        scorePercent: s.scorePercent,
        earlierSeconds: info.terminated ? row.earlierSeconds + s.sessionSeconds : row.earlierSeconds,
        sessionSeconds: info.terminated ? 0 : s.sessionSeconds,
        updatedAt: new Date(),
        endedAt: ended ? new Date() : null,
      })
      .where(eq(scormAttempts.id, attemptId));
    return { ok: true as const, ended };
  });
}

export interface ItemResult {
  done: boolean;
  /** The score that counts, under the item's rule (best, latest or first). */
  scorePercent: number | null;
  passed: boolean;
  attempts: number;
  attemptsLeft: number | null;
}

/** Whether a learner has done a SCORM item, and the score that counts, under the item's current settings. */
export async function itemResult(
  db: Database,
  key: Omit<LaunchKey, "packageId">,
  item: ScormItem,
  version: "1.2" | "2004",
  pkgInfo: PackageInfo,
  countFrom: Date | null = null,
): Promise<ItemResult> {
  const all = await db
    .select()
    .from(scormAttempts)
    .where(
      and(
        eq(scormAttempts.courseId, key.courseId),
        eq(scormAttempts.itemId, key.itemId),
        eq(scormAttempts.userId, key.userId),
        eq(scormAttempts.packageRev, key.packageRev),
      ),
    )
    .orderBy(asc(scormAttempts.number));
  const rows = countFrom ? all.filter((r) => r.startedAt >= countFrom) : all;
  // Recalculated from what each attempt saved, so a changed pass mark applies to earlier attempts too.
  const outcomes = rows.map((r) =>
    summarise(version, r.data as ScormData, {
      passMark: item.passMark,
      completionThreshold: pkgInfo.completionThreshold,
      masteryScore: pkgInfo.masteryScore,
    }),
  );
  const meets = (o: (typeof outcomes)[number]) =>
    item.doneWhen === "passed"
      ? o.success === "passed"
      : item.doneWhen === "completed"
        ? o.completion === "completed"
        : o.success === "passed" || o.completion === "completed";
  const scored = outcomes.filter((o) => o.scorePercent !== null);
  const pick =
    item.scoreCounts === "first"
      ? scored[0]
      : item.scoreCounts === "latest"
        ? scored.at(-1)
        : scored.reduce<(typeof scored)[number] | undefined>(
            (best, o) => (!best || (o.scorePercent ?? 0) > (best.scorePercent ?? 0) ? o : best),
            undefined,
          );
  return {
    done: outcomes.some(meets),
    scorePercent: pick?.scorePercent ?? null,
    passed: outcomes.some((o) => o.success === "passed"),
    attempts: rows.length,
    attemptsLeft: item.attempts === null ? null : Math.max(0, item.attempts - rows.length),
  };
}

/** Every attempt by everyone at an item, newest first (for reports and checks). */
export async function listAttempts(db: Database, courseId: string, itemId: string) {
  return db
    .select()
    .from(scormAttempts)
    .where(and(eq(scormAttempts.courseId, courseId), eq(scormAttempts.itemId, itemId)))
    .orderBy(desc(scormAttempts.updatedAt));
}
