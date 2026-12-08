import type { Block, Course, Item } from "./course-model";
import { itemMinutes } from "./course-stages";
import type { ItemStatus } from "./progress";

/**
 * The course as a learner's page is given it (security review M4): what the learner needs to see and do, and
 * nothing more. Items not open yet keep their place, title and length but none of their content; exams keep what
 * the learner is told about them but not the settings meant for staff; knowledge checks do not say where their
 * questions come from; and quick questions inside pages hold no answers (the server marks them). The server always
 * works from the full course.
 */

/** Stands in for a file an item not open yet holds, so the item's description stays the same without naming it. */
export const HELD_BACK = "held-back";

/** A quick question's answers without saying which is right or why: the server marks it. */
function blockForLearner(b: Block): Block {
  if (b.type !== "question") return b;
  return { ...b, options: b.options.map((o) => ({ id: o.id, text: o.text, correct: false, feedback: "" })) };
}

/** One item as a learner's page holds it. `open` is false for an item the learner cannot open yet. */
export function itemForLearner(item: Item, open: boolean): Item {
  // The length is worked out from the content, so it is fixed before any content is taken out.
  const minutes = itemMinutes(item);
  const it = { ...item, minutes } as Item;
  switch (it.kind) {
    case "page":
      return open
        ? { ...it, blocks: it.blocks.map(blockForLearner) }
        : { ...it, blocks: [], lead: it.lead === undefined ? undefined : "" };
    case "video":
      return open
        ? it
        : {
            ...it,
            fileKey: it.fileKey ? HELD_BACK : "",
            captionsKey: it.captionsKey ? HELD_BACK : "",
            fileName: "",
            transcript: "",
          };
    case "document":
      return open ? it : { ...it, fileKey: it.fileKey ? HELD_BACK : "", fileName: "", description: "" };
    case "scorm":
      return open ? it : { ...it, packageId: "", packageName: "", packageTitle: "" };
    case "check":
      // The questions themselves come separately, drawn by the server; the question list stays for its count.
      return { ...it, intro: open ? it.intro : "", bankId: "", topic: "" };
    case "exam":
      return {
        ...it,
        intro: open ? it.intro : "",
        passMarkNote: "",
        // Where the questions come from stays on the server; the learner is told only how many.
        plan: it.plan.map((r) => ({ ...r, bankId: "", topic: "" })),
        // The learner is told what is recorded and asked of them; the thresholds staff work to stay on the server.
        integrity: {
          ...it.integrity,
          restAfter: null,
          sharedWrong: false,
          fastSeconds: null,
          jumpPoints: null,
          leftTimes: null,
        },
      };
    case "scenario":
      return open ? it : { ...it, situation: "", steps: [], end: "", ...(it.endings ? { endings: [] } : {}) };
    case "example":
      return open ? it : { ...it, intro: "", steps: [] };
    case "slides":
      return open ? it : { ...it, fileKey: it.fileKey ? HELD_BACK : "", fileName: "", notes: "" };
    case "audio":
      return open ? it : { ...it, fileKey: it.fileKey ? HELD_BACK : "", fileName: "", transcript: "" };
    case "evidence":
      return open ? it : { ...it, task: "", criteria: [], handIn: "" };
    case "live":
      return open ? it : { ...it, joinLink: "", details: "" };
    case "form":
      return open ? it : { ...it, intro: "", questions: [] };
  }
}

/**
 * The course for a learner's page. `statuses` are the learner's: an item marked locked loses its content. With
 * `keepLocked` (the visitor demo, where a part finished on screen opens the next without the server) locked items
 * keep their content; everything else is still taken out.
 */
export function learnerDoc(
  doc: Course,
  statuses: Record<string, ItemStatus>,
  options: { keepLocked?: boolean } = {},
): Course {
  return {
    ...doc,
    modules: doc.modules.map((m) => ({
      ...m,
      items: m.items.map((it) =>
        itemForLearner(it, Boolean(options.keepLocked) || statuses[it.id]?.state !== "locked"),
      ),
    })),
  };
}
