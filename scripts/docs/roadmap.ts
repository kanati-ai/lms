import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as z from "zod";
import type { Problem } from "./sources.ts";

/**
 * The product roadmap, as far as the documentation needs it (docs/features/documentation.md, section 8). It is kept
 * outside this repository: items.json holds each item's number, phase, area and words, and the status files hold
 * how far each is built. It is read only when its folder is on the computer, so nothing here depends on it, and
 * only the item numbers are written into the map; the words appear only on the documentation map page, which is
 * made on that computer and kept beside the roadmap.
 */

export const ROADMAP_STATUSES = ["done", "part", "not", "moved"] as const;
export type RoadmapStatus = (typeof ROADMAP_STATUSES)[number];

export const ROADMAP_STATUS_WORDS: Record<RoadmapStatus, string> = {
  done: "Done",
  part: "Part built",
  not: "Not built",
  moved: "Moved",
};

/** Built, at least in part: such an item belongs to exactly one feature of the map. */
export const isBuilt = (s: RoadmapStatus) => s === "done" || s === "part";

export type RoadmapItem = {
  id: number;
  phase: string;
  area: string;
  text: string;
  status: RoadmapStatus;
  note: string;
};

/** The status files, in the order they are read: a later file's status for an item replaces an earlier one's. */
export const STATUS_FILES = ["status-p1.json", "status-p23.json", "status-extra.json"];

const itemsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    phase: z.string().min(1),
    area: z.string().min(1),
    item: z.string().min(1),
  }),
);
const statusSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    status: z.enum(ROADMAP_STATUSES),
    note: z.string().default(""),
  }),
);

/**
 * Where the roadmap is, when this computer has it: KANATI_ROADMAP_DIR (set in folders.local, never committed), and
 * nowhere else. A folder without items.json is not a roadmap.
 */
export function roadmapDir(env = process.env): string | null {
  const dir = env.KANATI_ROADMAP_DIR;
  return dir && existsSync(join(dir, "items.json")) ? dir : null;
}

const readJson = (dir: string, name: string): unknown => JSON.parse(readFileSync(join(dir, name), "utf8"));

/**
 * Every roadmap item with its status. An item with no status counts as not built, and an item given a status by
 * two files takes the later file's; both are noted.
 */
export function loadRoadmap(dir: string): { items: RoadmapItem[]; problems: Problem[]; notes: string[] } {
  const problems: Problem[] = [];
  const notes: string[] = [];
  const where = (name: string) => `roadmap: ${name}`;
  const parse = <T>(name: string, schema: z.ZodType<T>): T | null => {
    let raw: unknown;
    try {
      raw = readJson(dir, name);
    } catch (e) {
      problems.push({ where: where(name), message: `Not readable as JSON: ${(e as Error).message}` });
      return null;
    }
    const got = schema.safeParse(raw);
    if (got.success) return got.data;
    for (const i of got.error.issues)
      problems.push({
        where: where(name),
        message: `${i.path.map(String).join(".") || "file"}: ${i.message}`,
      });
    return null;
  };

  const raw = parse("items.json", itemsSchema) ?? [];
  const seen = new Set<number>();
  for (const i of raw) {
    if (seen.has(i.id))
      problems.push({ where: where("items.json"), message: `Two items have the number ${i.id}.` });
    seen.add(i.id);
  }

  const others = existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => /^status.*\.json$/.test(n) && !STATUS_FILES.includes(n))
        .sort()
    : [];
  const status = new Map<number, { status: RoadmapStatus; note: string; file: string }>();
  for (const file of [...STATUS_FILES, ...others]) {
    if (!existsSync(join(dir, file))) continue;
    for (const s of parse(file, statusSchema) ?? []) {
      const before = status.get(s.id);
      if (before)
        notes.push(
          `Roadmap item ${s.id} has a status in ${before.file} and in ${file}: the one in ${file} (${s.status}) is used.`,
        );
      status.set(s.id, { status: s.status, note: s.note, file });
    }
  }
  for (const id of status.keys())
    if (!seen.has(id))
      notes.push(`A status file gives a status for item ${id}, which is not on the roadmap.`);

  const items = raw.map((i): RoadmapItem => {
    const s = status.get(i.id);
    if (!s) notes.push(`Roadmap item ${i.id} has no status: it is counted as not built.`);
    return {
      id: i.id,
      phase: i.phase,
      area: i.area,
      text: i.item,
      status: s?.status ?? "not",
      note: s?.note ?? "",
    };
  });
  return { items, problems, notes };
}
