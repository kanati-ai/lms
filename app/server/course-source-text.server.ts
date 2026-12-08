import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { courseSources, courseSourceTexts, courseSourceVersions } from "~/db/schema";
import type { Database } from "~/server/db";
import {
  extensionOf,
  extractSourceText,
  type SourceText,
  splitSections,
  tooLarge,
  unreadableType,
} from "~/server/source-text";
import type { Storage } from "~/server/storage/types";

/**
 * A course's source documents as Claude reads them (docs/features/course-builder-claude.md, sections 5 and 8):
 * which can be read, and each one's text in sections. The text of a version is worked out once and kept.
 * Callers check that the person may build courses.
 */

/** Goes up when the reading code changes, so text kept by an earlier reader is worked out again. */
export const READER = 1;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SourceForClaude = {
  id: string;
  title: string;
  use: string;
  fileName: string;
  /** What the file is: pdf, docx, pptx, xlsx, csv, txt, and the kinds that cannot be read. */
  type: string;
  size: number;
  version: number;
  /** "unknown" until the file has been read once. */
  canRead: "yes" | "no" | "unknown";
  /** Why not, when it cannot be read. */
  reason: string;
  /** How many sections its text comes in, once read. */
  sections: number | null;
  /** How many pages, slides or sheets, once read. */
  units: number | null;
  unitName: string;
};

/** Each source and whether Claude can read it, from its type and anything already read. Reads no files. */
export async function sourcesForClaude(db: Database, courseId: string): Promise<SourceForClaude[]> {
  if (!UUID.test(courseId)) return [];
  const rows = await db
    .select({ source: courseSources, file: courseSourceVersions })
    .from(courseSources)
    .innerJoin(
      courseSourceVersions,
      and(
        eq(courseSourceVersions.sourceId, courseSources.id),
        eq(courseSourceVersions.version, courseSources.version),
      ),
    )
    .where(and(eq(courseSources.courseId, courseId), isNull(courseSources.removedAt)))
    .orderBy(asc(courseSources.createdAt));
  if (rows.length === 0) return [];
  const read = await db
    .select()
    .from(courseSourceTexts)
    .where(
      inArray(
        courseSourceTexts.sourceId,
        rows.map((r) => r.source.id),
      ),
    );
  return rows.map(({ source, file }) => {
    const type = extensionOf(file.fileKey);
    const never = unreadableType(type);
    const kept = read.find(
      (t) => t.sourceId === source.id && t.version === source.version && t.reader === READER,
    );
    return {
      id: source.id,
      title: source.title,
      use: source.use,
      fileName: file.fileName,
      type,
      size: file.size,
      version: source.version,
      canRead: never ? "no" : kept ? (kept.readable ? "yes" : "no") : "unknown",
      reason: never ?? (kept && !kept.readable ? kept.reason : ""),
      sections: kept?.readable ? splitSections(kept.content).length : null,
      units: kept?.units ?? null,
      unitName: kept?.unitName ?? "",
    };
  });
}

export type SourceRead =
  | {
      ok: true;
      title: string;
      fileName: string;
      version: number;
      sections: string[];
      units: number | null;
      unitName: string;
    }
  | { ok: false; reason: string; notFound?: boolean };

/** One source's text in sections, reading the file the first time and keeping the result for that version. */
export async function readSourceText(
  db: Database,
  storage: Storage,
  courseId: string,
  sourceId: string,
): Promise<SourceRead> {
  const missing: SourceRead = {
    ok: false,
    notFound: true,
    reason: "That source is not one of this course's sources.",
  };
  if (!UUID.test(courseId) || !UUID.test(sourceId)) return missing;
  const [row] = await db
    .select({ source: courseSources, file: courseSourceVersions })
    .from(courseSources)
    .innerJoin(
      courseSourceVersions,
      and(
        eq(courseSourceVersions.sourceId, courseSources.id),
        eq(courseSourceVersions.version, courseSources.version),
      ),
    )
    .where(
      and(
        eq(courseSources.id, sourceId),
        eq(courseSources.courseId, courseId),
        isNull(courseSources.removedAt),
      ),
    )
    .limit(1);
  if (!row) return missing;
  const { source, file } = row;
  const result = (t: {
    readable: boolean;
    reason: string;
    content: string;
    units: number | null;
    unitName: string;
  }) =>
    t.readable
      ? ({
          ok: true,
          title: source.title,
          fileName: file.fileName,
          version: source.version,
          sections: splitSections(t.content),
          units: t.units,
          unitName: t.unitName,
        } as const)
      : ({ ok: false, reason: t.reason } as const);
  const [kept] = await db
    .select()
    .from(courseSourceTexts)
    .where(and(eq(courseSourceTexts.sourceId, source.id), eq(courseSourceTexts.version, source.version)))
    .limit(1);
  if (kept && kept.reader === READER) return result(kept);
  const type = extensionOf(file.fileKey);
  const never = unreadableType(type) ?? tooLarge(type, file.size);
  let text: SourceText | null = never ? { readable: false, reason: never, units: null, unitName: "" } : null;
  if (!text) {
    const stored = await storage.get(file.fileKey);
    // A file that has gone missing may come back, so that is not kept as the answer for this version.
    if (!stored) return { ok: false, reason: "This file is missing from the site's storage. Add it again." };
    text = await extractSourceText(type, new Uint8Array(await new Response(stored.body).arrayBuffer()));
  }
  const values = {
    reader: READER,
    readable: text.readable,
    reason: text.readable ? "" : text.reason,
    units: text.units,
    unitName: text.unitName,
    content: text.readable ? text.text : "",
    createdAt: new Date(),
  };
  await db
    .insert(courseSourceTexts)
    .values({ sourceId: source.id, version: source.version, ...values })
    .onConflictDoUpdate({ target: [courseSourceTexts.sourceId, courseSourceTexts.version], set: values });
  // Text kept for earlier versions of this source is no longer wanted.
  await db
    .delete(courseSourceTexts)
    .where(and(eq(courseSourceTexts.sourceId, source.id), ne(courseSourceTexts.version, source.version)));
  return result(values);
}
