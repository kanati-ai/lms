import { type Course, type Item, kindLabel } from "~/config/course-model";
import { itemMinutes } from "~/config/course-stages";
import { sessionWhen } from "~/config/live";
import { packageLabel } from "~/config/scorm-package";

/** Short true lines about an item, for the outline and the lists beside the work. */

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Page · 2 min", "Knowledge check · 3 questions", "Exam · 20 questions drawn · pass mark 80%". */
export function itemLine(item: Item): string {
  const kind = kindLabel(item.kind);
  const minutes = itemMinutes(item);
  const time = minutes === null ? "" : ` · ${minutes} min`;
  switch (item.kind) {
    case "page":
      return minutes === null && !item.blocks.some((b) => b.type === "image" && b.imageKey)
        ? `${kind} · not written yet`
        : `${kind}${time}`;
    case "video":
      return item.fileKey
        ? `${kind}${time} · ${
            item.captionsKey && item.transcript.trim()
              ? "captions and transcript"
              : item.captionsKey
                ? "captions, no transcript yet"
                : item.transcript.trim()
                  ? "transcript, no captions yet"
                  : "no captions or transcript yet"
          }`
        : `${kind} · no file yet`;
    case "document":
      return item.fileKey ? `${kind} · ${item.fileName || "PDF"}${time}` : `${kind} · no file yet`;
    case "scorm":
      return item.packageId
        ? `${packageLabel(item.packageVersion)} · ${item.packageName}${time}`
        : `${kind} · no file yet`;
    case "check": {
      const n = item.mode === "chosen" ? item.questionIds.length : item.bankId ? item.drawCount : 0;
      return n === 0
        ? `${kind} · no questions yet`
        : `${kind} · ${count(n, "question")}${item.mode === "draw" ? " drawn each try" : ""}`;
    }
    case "exam": {
      const n = item.plan.reduce((sum, row) => sum + row.count, 0);
      return n === 0
        ? `${kind} · no questions yet`
        : `${kind} · ${count(n, "question")} drawn · pass mark ${item.passMark}%`;
    }
    case "scenario": {
      const n = item.steps.length;
      return item.situation.trim() ? `${kind} · ${count(n, "decision")}${time}` : `${kind} · not written yet`;
    }
    case "example":
      return item.steps.some((x) => x.text.trim())
        ? `${kind} · ${count(item.steps.length, "step")}${time}`
        : `${kind} · not written yet`;
    case "slides":
      return item.fileKey ? `${kind} · ${item.fileName || "PDF"}${time}` : `${kind} · no file yet`;
    case "audio":
      return item.fileKey
        ? `${kind}${time} · ${item.transcript.trim() ? "transcript" : "no transcript yet"}`
        : `${kind} · no file yet`;
    case "evidence":
      return item.task.trim()
        ? `${kind} · ${count(item.criteria.filter((c) => c.trim()).length, "criterion", "criteria")}`
        : `${kind} · not set yet`;
    case "live":
      return item.startsAt
        ? `${kind} · ${sessionWhen(item.startsAt).replace(" (UK time)", "")}${time}`
        : `${kind} · no date yet`;
    case "form":
      return item.questions.length
        ? `${kind} · ${count(item.questions.length, "question")}`
        : `${kind} · no questions yet`;
  }
}

/** Required, Optional, Practice (a knowledge check never counts) or Counts (an exam that is required). */
export function itemStanding(item: Item): string {
  if (item.kind === "check") return "Practice";
  if (item.kind === "exam") return item.required ? "Counts" : "Optional";
  return item.required ? "Required" : "Optional";
}

/** "Module 2", or "Exam" style names for a module, as the rail shows them. */
export const partName = (doc: Course, index: number) =>
  doc.modules[index]?.title.trim() || `Module ${index + 1}`;

/** Which stage an item is worked on in. */
export const stageOfItem = (item: Item) =>
  item.kind === "check" || item.kind === "exam" ? "test" : "content";

/**
 * Where a check is put right, named as the screens now show it (decision 0076): the item by its name and module,
 * a module by its number, the course home, the cover and icon, or who can take the course on Publish.
 */
export function fixPlace(
  fix: { stage: string; item?: string; part?: string },
  doc: Pick<Course, "modules">,
): string {
  if (fix.item) {
    const m = doc.modules.findIndex((x) => x.items.some((i) => i.id === fix.item));
    const item = doc.modules[m]?.items.find((i) => i.id === fix.item);
    if (item) return `${item.title.trim() || kindLabel(item.kind)} (Module ${m + 1})`;
  }
  if (fix.part) {
    const m = doc.modules.findIndex((x) => x.id === fix.part);
    if (m > -1) return `Module ${m + 1}`;
  }
  switch (fix.stage) {
    case "brief":
      return "Course home";
    case "look":
      return "Cover and icon";
    case "outline":
    case "content":
    case "test":
      return "Modules";
    case "publish":
      return "Who can take it, on Publish";
    default:
      return "Settings";
  }
}
